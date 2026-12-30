import type { Geometry } from "@babylonjs/core/Meshes/geometry";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexBuffer } from "@babylonjs/core/Meshes/buffer";

/**
 * Edge-collapse simplifier that only ever drops triangles: the result is a shorter index list into
 * the same vertices, so UVs, normals and skin weights stay valid and distant copies can share the
 * full-detail vertex buffers. UV-seam and border vertices only slide along their own seam or border.
 */

const VALUES_PER_QUADRIC = 10;
/** Extra weight of the planes that hold borders and UV seams in place. */
const EDGE_PLANE_WEIGHT = 6;
/** Collapses that turn a face by more than about 75 degrees are refused. */
const MIN_FACE_TURN_COS = 0.25;
const MAX_PASSES = 40;

const WELD_GRID = 2 ** 17 - 1;

/** Lowest vertex index at the same position, for every vertex. */
function weldPositions(positions: ArrayLike<number>): Uint32Array {
  const count = positions.length / 3;
  let low = Infinity;
  let high = -Infinity;
  for (let i = 0; i < count * 3; i += 1) {
    low = Math.min(low, positions[i] ?? 0);
    high = Math.max(high, positions[i] ?? 0);
  }
  const cells = WELD_GRID / Math.max(1e-6, high - low);
  const cell = (i: number): number => Math.round(((positions[i] ?? 0) - low) * cells);
  const ids = new Uint32Array(count);
  const seen = new Map<number, number>();
  for (let v = 0; v < count; v += 1) {
    const key =
      (cell(v * 3) * (WELD_GRID + 1) + cell(v * 3 + 1)) * (WELD_GRID + 1) + cell(v * 3 + 2);
    const known = seen.get(key);
    if (known === undefined) {
      seen.set(key, v);
      ids[v] = v;
    } else {
      ids[v] = known;
    }
  }
  return ids;
}

function addPlane(
  q: Float64Array,
  point: number,
  a: number,
  b: number,
  c: number,
  d: number,
  weight: number,
): void {
  const o = point * VALUES_PER_QUADRIC;
  const terms = [a * a, a * b, a * c, a * d, b * b, b * c, b * d, c * c, c * d, d * d];
  for (let i = 0; i < VALUES_PER_QUADRIC; i += 1) {
    q[o + i] = (q[o + i] ?? 0) + (terms[i] ?? 0) * weight;
  }
}

function quadricError(q: Float64Array, point: number, x: number, y: number, z: number): number {
  const o = point * VALUES_PER_QUADRIC;
  const at = (i: number): number => q[o + i] ?? 0;
  return (
    at(0) * x * x +
    2 * at(1) * x * y +
    2 * at(2) * x * z +
    2 * at(3) * x +
    at(4) * y * y +
    2 * at(5) * y * z +
    2 * at(6) * y +
    at(7) * z * z +
    2 * at(8) * z +
    at(9)
  );
}

/** Index list with about `targetTriangles` triangles; more when seams or shape prevent it. */
export function simplifyIndices(
  positions: ArrayLike<number>,
  indices: ArrayLike<number>,
  targetTriangles: number,
): Uint32Array {
  const weld = weldPositions(positions);
  const vertexCount = positions.length / 3;
  const px = (v: number): number => positions[v * 3] ?? 0;
  const py = (v: number): number => positions[v * 3 + 1] ?? 0;
  const pz = (v: number): number => positions[v * 3 + 2] ?? 0;
  let tris = Uint32Array.from(indices);

  const faceNormal = (a: number, b: number, c: number): [number, number, number] => {
    const ux = px(b) - px(a);
    const uy = py(b) - py(a);
    const uz = pz(b) - pz(a);
    const vx = px(c) - px(a);
    const vy = py(c) - py(a);
    const vz = pz(c) - pz(a);
    return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
  };

  const quadrics = new Float64Array(vertexCount * VALUES_PER_QUADRIC);
  // Directed edge between welded points -> the vertex pair that drew it, to find borders and seams
  const edgeKey = (a: number, b: number): number => a * vertexCount + b;
  const drawnEdges = new Map<number, number>();
  for (let i = 0; i < tris.length; i += 3) {
    for (let k = 0; k < 3; k += 1) {
      const a = tris[i + k] ?? 0;
      const b = tris[i + ((k + 1) % 3)] ?? 0;
      drawnEdges.set(edgeKey(weld[a] ?? 0, weld[b] ?? 0), edgeKey(a, b));
    }
  }
  for (let i = 0; i < tris.length; i += 3) {
    const corners = [tris[i] ?? 0, tris[i + 1] ?? 0, tris[i + 2] ?? 0] as const;
    const [nx, ny, nz] = faceNormal(corners[0], corners[1], corners[2]);
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-14) continue;
    const a = nx / len;
    const b = ny / len;
    const c = nz / len;
    const d = -(a * px(corners[0]) + b * py(corners[0]) + c * pz(corners[0]));
    for (const corner of corners) {
      addPlane(quadrics, weld[corner] ?? 0, a, b, c, d, len);
    }
    for (let k = 0; k < 3; k += 1) {
      const v0 = corners[k] ?? 0;
      const v1 = corners[(k + 1) % 3] ?? 0;
      const w0 = weld[v0] ?? 0;
      const w1 = weld[v1] ?? 0;
      if (drawnEdges.get(edgeKey(w1, w0)) === edgeKey(v1, v0)) continue;
      const ex = px(v1) - px(v0);
      const ey = py(v1) - py(v0);
      const ez = pz(v1) - pz(v0);
      const sx = ey * c - ez * b;
      const sy = ez * a - ex * c;
      const sz = ex * b - ey * a;
      const sl = Math.hypot(sx, sy, sz);
      if (sl < 1e-14) continue;
      const sd = -(sx * px(v0) + sy * py(v0) + sz * pz(v0)) / sl;
      const weight = (ex * ex + ey * ey + ez * ez) * EDGE_PLANE_WEIGHT;
      addPlane(quadrics, w0, sx / sl, sy / sl, sz / sl, sd, weight);
      addPlane(quadrics, w1, sx / sl, sy / sl, sz / sl, sd, weight);
    }
  }

  for (let pass = 0; pass < MAX_PASSES && tris.length / 3 > targetTriangles; pass += 1) {
    const faceCount = tris.length / 3;
    // Faces around every welded point
    const start = new Uint32Array(vertexCount + 1);
    for (const v of tris) {
      const w = (weld[v] ?? 0) + 1;
      start[w] = (start[w] ?? 0) + 1;
    }
    for (let v = 0; v < vertexCount; v += 1) {
      start[v + 1] = (start[v + 1] ?? 0) + (start[v] ?? 0);
    }
    const cursor = start.slice();
    const around = new Uint32Array(tris.length);
    const edges = new Set<number>();
    for (let f = 0; f < faceCount; f += 1) {
      for (let k = 0; k < 3; k += 1) {
        const w = weld[tris[f * 3 + k] ?? 0] ?? 0;
        const next = weld[tris[f * 3 + ((k + 1) % 3)] ?? 0] ?? 0;
        around[cursor[w] ?? 0] = f;
        cursor[w] = (cursor[w] ?? 0) + 1;
        edges.add(edgeKey(Math.min(w, next), Math.max(w, next)));
      }
    }

    const moves: { from: number; to: number; cost: number }[] = [];
    for (const key of edges) {
      const a = Math.floor(key / vertexCount);
      const b = key % vertexCount;
      const costAb = quadricError(quadrics, a, px(b), py(b), pz(b));
      const costBa = quadricError(quadrics, b, px(a), py(a), pz(a));
      moves.push({ from: a, to: b, cost: costAb }, { from: b, to: a, cost: costBa });
    }
    moves.sort((m, n) => m.cost - n.cost);

    const locked = new Uint8Array(vertexCount);
    const removed = new Uint8Array(faceCount);
    let live = faceCount;
    let collapsed = 0;
    // Only the cheaper part of the candidates per pass, so costs stay up to date
    const costLimit = moves[Math.floor(moves.length * 0.4)]?.cost ?? 0;
    for (const { from, to, cost } of moves) {
      if (live <= targetTriangles || cost > costLimit) break;
      if (locked[from] || locked[to]) continue;
      const first = start[from] ?? 0;
      const last = start[from + 1] ?? 0;

      // Every vertex drawn at `from` needs a partner at `to` in its own UV island
      const partner = new Map<number, number>();
      for (let i = first; i < last; i += 1) {
        const f = around[i] ?? 0;
        let own = -1;
        let other = -1;
        for (let k = 0; k < 3; k += 1) {
          const v = tris[f * 3 + k] ?? 0;
          if (weld[v] === from) own = v;
          else if (weld[v] === to) other = v;
        }
        if (own >= 0 && other >= 0) partner.set(own, other);
      }
      let allowed = true;
      for (let i = first; i < last && allowed; i += 1) {
        const f = around[i] ?? 0;
        const v = [tris[f * 3] ?? 0, tris[f * 3 + 1] ?? 0, tris[f * 3 + 2] ?? 0] as const;
        const k = v.findIndex((corner) => weld[corner] === from);
        const own = v[k] ?? 0;
        if (!partner.has(own)) {
          allowed = false;
        } else if (!v.some((corner) => weld[corner] === to)) {
          const before = faceNormal(v[0], v[1], v[2]);
          const moved = v.map((corner, i2) => (i2 === k ? to : corner));
          const after = faceNormal(moved[0] ?? 0, moved[1] ?? 0, moved[2] ?? 0);
          const dot = before[0] * after[0] + before[1] * after[1] + before[2] * after[2];
          const size = Math.hypot(...before) * Math.hypot(...after);
          allowed = dot > size * MIN_FACE_TURN_COS;
        }
      }
      if (!allowed) continue;

      for (let i = first; i < last; i += 1) {
        const f = around[i] ?? 0;
        for (let k = 0; k < 3; k += 1) {
          const v = tris[f * 3 + k] ?? 0;
          locked[weld[v] ?? 0] = 1;
          if (weld[v] === from) tris[f * 3 + k] = partner.get(v) ?? v;
        }
        const w0 = weld[tris[f * 3] ?? 0];
        const w1 = weld[tris[f * 3 + 1] ?? 0];
        const w2 = weld[tris[f * 3 + 2] ?? 0];
        if (removed[f] === 0 && (w0 === w1 || w1 === w2 || w0 === w2)) {
          removed[f] = 1;
          live -= 1;
        }
      }
      locked[to] = 1;
      for (let i = 0; i < VALUES_PER_QUADRIC; i += 1) {
        const o = to * VALUES_PER_QUADRIC + i;
        quadrics[o] = (quadrics[o] ?? 0) + (quadrics[from * VALUES_PER_QUADRIC + i] ?? 0);
      }
      collapsed += 1;
    }
    if (collapsed === 0) break;
    const kept = new Uint32Array(live * 3);
    let write = 0;
    for (let f = 0; f < faceCount; f += 1) {
      if (removed[f] === 1) continue;
      kept[write] = tris[f * 3] ?? 0;
      kept[write + 1] = tris[f * 3 + 1] ?? 0;
      kept[write + 2] = tris[f * 3 + 2] ?? 0;
      write += 3;
    }
    tris = kept;
  }
  return tris;
}

const COPIED_VERTEX_KINDS: readonly string[] = [
  VertexBuffer.PositionKind,
  VertexBuffer.NormalKind,
  VertexBuffer.TangentKind,
  VertexBuffer.UVKind,
  VertexBuffer.UV2Kind,
  VertexBuffer.ColorKind,
];

/** A lighter copy of a static mesh for far-away instances: same material, parent and transform. */
export function createFarMesh(source: Mesh, name: string, ratio: number): Mesh | null {
  const positions = source.getVerticesData(VertexBuffer.PositionKind);
  const indices = source.getIndices();
  if (!positions || !indices || indices.length === 0) {
    return null;
  }
  const kept = simplifyIndices(positions, indices, Math.round((indices.length / 3) * ratio));
  const remap = new Map<number, number>();
  const compact = kept.map((v) => {
    const known = remap.get(v) ?? remap.size;
    remap.set(v, known);
    return known;
  });
  const far = new Mesh(name, source.getScene(), source.parent);
  const vertexCount = positions.length / 3;
  for (const kind of COPIED_VERTEX_KINDS) {
    const data = source.getVerticesData(kind);
    if (!data) continue;
    const stride = data.length / vertexCount;
    const out = new Float32Array(remap.size * stride);
    for (const [from, to] of remap) {
      for (let k = 0; k < stride; k += 1) {
        out[to * stride + k] = data[from * stride + k] ?? 0;
      }
    }
    far.setVerticesData(kind, out, false, stride);
  }
  far.setIndices(compact);
  far.position.copyFrom(source.position);
  far.rotation.copyFrom(source.rotation);
  far.rotationQuaternion = source.rotationQuaternion?.clone() ?? null;
  far.scaling.copyFrom(source.scaling);
  far.sideOrientation = source.sideOrientation;
  far.hasVertexAlpha = source.hasVertexAlpha;
  far.material = source.material;
  far.receiveShadows = source.receiveShadows;
  far.isPickable = false;
  return far;
}

interface IndexRanges {
  readonly fullCount: number;
  readonly farCount: number;
}

/** Geometry outlives a game mount in the model catalog, so what was appended to it is kept with it. */
const appendedRanges = new WeakMap<Geometry, IndexRanges>();

/**
 * Switches one skinned mesh between full and far detail by drawing a different part of a shared
 * index buffer: no second mesh, skeleton, material or vertex buffer.
 */
export class IndexLodSwitch {
  private readonly mesh: Mesh;
  private readonly ranges: IndexRanges;
  private far = false;

  private constructor(mesh: Mesh, ranges: IndexRanges) {
    this.mesh = mesh;
    this.ranges = ranges;
    this.apply();
  }

  static attach(mesh: Mesh, ratio: number): IndexLodSwitch | null {
    const geometry = mesh.geometry;
    if (!geometry || mesh.subMeshes.length !== 1) {
      return null;
    }
    let ranges = appendedRanges.get(geometry);
    if (!ranges) {
      const positions = geometry.getVerticesData(VertexBuffer.PositionKind);
      const full = geometry.getIndices();
      if (!positions || !full || full.length === 0) {
        return null;
      }
      const far = simplifyIndices(positions, full, Math.round((full.length / 3) * ratio));
      const both = new Uint32Array(full.length + far.length);
      both.set(full);
      both.set(far, full.length);
      ranges = { fullCount: full.length, farCount: far.length };
      appendedRanges.set(geometry, ranges);
      geometry.setIndices(both, geometry.getTotalVertices());
    }
    return new IndexLodSwitch(mesh, ranges);
  }

  get isFar(): boolean {
    return this.far;
  }

  setFar(far: boolean): void {
    if (far !== this.far) {
      this.far = far;
      this.apply();
    }
  }

  private apply(): void {
    const subMesh = this.mesh.subMeshes[0];
    if (subMesh) {
      subMesh.indexStart = this.far ? this.ranges.fullCount : 0;
      subMesh.indexCount = this.far ? this.ranges.farCount : this.ranges.fullCount;
    }
  }
}
