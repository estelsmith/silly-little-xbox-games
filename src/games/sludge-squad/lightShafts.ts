import { Mesh } from "@babylonjs/core/Meshes/mesh";
import "@babylonjs/core/Meshes/thinInstanceMesh";

export interface LightShaft {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly width: number;
  readonly length: number;
}

interface Direction {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** Below the first distance a shaft is invisible, so none crosses the screen as a slab. */
const NEAR_FADE_START = 9;
const NEAR_FADE_END = 24;
const FAR_FADE_START = 60;
const FAR_FADE_END = 105;

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = Math.min(1, Math.max(0, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** Brightness (0..1) of a shaft whose axis passes `distance` metres from the camera. */
export function lightShaftFade(distance: number): number {
  return (
    smoothstep(NEAR_FADE_START, NEAR_FADE_END, distance) *
    (1 - smoothstep(FAR_FADE_START, FAR_FADE_END, distance))
  );
}

/**
 * Writes a unit plane's world matrix so it lies along the light direction and turns about that axis
 * to face the camera, like a beam seen from any side. Returns the shaft's fade.
 */
export function writeLightShaftMatrix(
  out: Float32Array,
  offset: number,
  shaft: LightShaft,
  axis: Direction,
  camX: number,
  camY: number,
  camZ: number,
): number {
  const dx = camX - shaft.x;
  const dy = camY - shaft.y;
  const dz = camZ - shaft.z;
  const half = shaft.length * 0.5;
  const along = Math.min(half, Math.max(-half, dx * axis.x + dy * axis.y + dz * axis.z));
  // Vector from the nearest point on the axis to the camera
  const tx = dx - axis.x * along;
  const ty = dy - axis.y * along;
  const tz = dz - axis.z * along;
  const distance = Math.sqrt(tx * tx + ty * ty + tz * tz);

  let rx = axis.y * dz - axis.z * dy;
  let ry = axis.z * dx - axis.x * dz;
  let rz = axis.x * dy - axis.y * dx;
  const len = Math.sqrt(rx * rx + ry * ry + rz * rz);
  if (len > 1e-4) {
    rx /= len;
    ry /= len;
    rz /= len;
  } else {
    rx = 1;
    ry = 0;
    rz = 0;
  }
  out[offset] = rx * shaft.width;
  out[offset + 1] = ry * shaft.width;
  out[offset + 2] = rz * shaft.width;
  out[offset + 3] = 0;
  out[offset + 4] = axis.x * shaft.length;
  out[offset + 5] = axis.y * shaft.length;
  out[offset + 6] = axis.z * shaft.length;
  out[offset + 7] = 0;
  out[offset + 8] = ry * axis.z - rz * axis.y;
  out[offset + 9] = rz * axis.x - rx * axis.z;
  out[offset + 10] = rx * axis.y - ry * axis.x;
  out[offset + 11] = 0;
  out[offset + 12] = shaft.x;
  out[offset + 13] = shaft.y;
  out[offset + 14] = shaft.z;
  out[offset + 15] = 1;
  return lightShaftFade(distance);
}

/** One draw call of camera-facing light shafts. `mesh` must be a 1x1 plane with an additive material. */
export class LightShaftBatch {
  public readonly mesh: Mesh;
  private readonly shafts: readonly LightShaft[];
  private readonly axis: Direction;
  private readonly matrices: Float32Array;
  private readonly colors: Float32Array;

  public constructor(mesh: Mesh, shafts: readonly LightShaft[], sunDirection: Direction) {
    this.mesh = mesh;
    this.shafts = shafts;
    // Steeper than the real sun so that low sunrise light still reads as beams through the canopy
    const upX = -sunDirection.x;
    const upY = Math.abs(sunDirection.y) * 1.6;
    const upZ = -sunDirection.z;
    const len = Math.sqrt(upX * upX + upY * upY + upZ * upZ) || 1;
    this.axis = { x: upX / len, y: upY / len, z: upZ / len };
    this.matrices = new Float32Array(shafts.length * 16);
    this.colors = new Float32Array(shafts.length * 4).fill(1);
    mesh.isPickable = false;
    // Fog blends an additive surface towards the fog colour, which would paint the whole plane
    mesh.applyFog = false;
    mesh.alwaysSelectAsActiveMesh = true;
    this.update(0, 0, 0);
    mesh.thinInstanceSetBuffer("matrix", this.matrices, 16, false);
    mesh.thinInstanceSetBuffer("color", this.colors, 4, false);
  }

  public update(camX: number, camY: number, camZ: number): void {
    let brightest = 0;
    for (let i = 0; i < this.shafts.length; i += 1) {
      const shaft = this.shafts[i];
      if (!shaft) continue;
      const fade = writeLightShaftMatrix(this.matrices, i * 16, shaft, this.axis, camX, camY, camZ);
      const c = i * 4;
      this.colors[c] = fade;
      this.colors[c + 1] = fade;
      this.colors[c + 2] = fade;
      brightest = Math.max(brightest, fade);
    }
    this.mesh.isVisible = brightest > 0.004;
    if (this.mesh.isVisible && this.mesh.thinInstanceCount > 0) {
      this.mesh.thinInstanceBufferUpdated("matrix");
      this.mesh.thinInstanceBufferUpdated("color");
    }
  }
}
