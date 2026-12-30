import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";

/**
 * Replaces the flat normals of crossed foliage cards with normals that point up and away from the
 * plant's centre line.
 *
 * A card's own normal faces sideways, so any plant between the camera and the sun is lit from behind
 * and turns into a black cut-out. Real foliage scatters light, and rounded normals approximate that:
 * the crown catches sky light from every direction. The material must not use two-sided lighting,
 * which would flip these normals on the cards' back faces.
 *
 * `centerY` is the height the normals radiate from; `upBias` is how strongly they lean to the sky.
 */
export function roundFoliageNormals(mesh: Mesh, centerY: number, upBias: number): void {
  const positions = mesh.getVerticesData(VertexBuffer.PositionKind);
  if (!positions) {
    return;
  }
  const normals = new Float32Array(positions.length);
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i] ?? 0;
    const y = (positions[i + 1] ?? 0) - centerY;
    const z = positions[i + 2] ?? 0;
    const out = Math.hypot(x, y, z) || 1;
    const nx = x / out;
    const ny = Math.max(0, y / out) + upBias;
    const nz = z / out;
    const len = Math.hypot(nx, ny, nz) || 1;
    normals[i] = nx / len;
    normals[i + 1] = ny / len;
    normals[i + 2] = nz / len;
  }
  mesh.setVerticesData(VertexBuffer.NormalKind, normals, false);
}

/**
 * Rewrites a mesh's vertex colours so that their luminance averages about `target`, keeping hue.
 * `contrast` (0..1) says how much of the light and dark variation between vertices survives.
 *
 * The baked colours of a foliage model multiply an already dark leaf texture, which left it black
 * apart from a few bright tips. Run this once per geometry: contrast is reduced on every call.
 */
export function liftVertexColors(mesh: Mesh, target: number, contrast: number): void {
  const colors = mesh.getVerticesData(VertexBuffer.ColorKind);
  const count = mesh.getTotalVertices();
  if (!colors || count === 0) {
    return;
  }
  const stride = colors.length / count;
  let sum = 0;
  for (let i = 0; i < colors.length; i += stride) {
    sum += luminance(colors, i);
  }
  const mean = sum / count;
  if (mean <= 1e-4) {
    return;
  }
  const lifted = new Float32Array(colors);
  for (let i = 0; i < lifted.length; i += stride) {
    const own = Math.max(luminance(colors, i), 1e-3);
    const scale = (target * Math.pow(own / mean, contrast)) / own;
    for (let c = i; c < i + 3; c += 1) {
      lifted[c] = (lifted[c] ?? 0) * scale;
    }
  }
  mesh.setVerticesData(VertexBuffer.ColorKind, lifted, false, stride);
}

function luminance(colors: ArrayLike<number>, i: number): number {
  return (colors[i] ?? 0) * 0.2126 + (colors[i + 1] ?? 0) * 0.7152 + (colors[i + 2] ?? 0) * 0.0722;
}
