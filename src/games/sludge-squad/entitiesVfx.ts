import "@babylonjs/core/Meshes/thinInstanceMesh";
import { Constants } from "@babylonjs/core/Engines/constants";
import { Effect } from "@babylonjs/core/Materials/effect";
import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import type { BaseTexture } from "@babylonjs/core/Materials/Textures/baseTexture";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { GORE_ATLAS_COLS, GORE_ATLAS_ROWS } from "./goreTextures.ts";

/**
 * Camera-facing sprite batches for every short-lived particle the entity renderer draws (blood,
 * goo, mud, dust, sparks, embers). One draw call per batch, nothing pooled per particle: callers
 * push sprites each frame between `begin()` and `commit()`.
 *
 * Each thin-instance "matrix" slot is used as four packed vec4s, not as a transform:
 *   world0 = centre.xyz, width
 *   world1 = stretch axis.xyz, length (0 = unstretched, uses roll)
 *   world2 = roll, atlas frame, erosion threshold, emissive gain
 *   world3 = colour rgb, alpha
 */
const SPRITE_STRIDE = 16;

/** `goo`: lit, eroded gore-atlas sprites. `spark`: additive, unlit streaks and glows. */
export type SpriteBatchKind = "goo" | "spark";

/** Largest world size a sprite may have, as a multiple of its distance to the camera. */
const GOO_MAX_SIZE_PER_METRE = 0.34;
const SPARK_MAX_WIDTH_PER_METRE = 0.012;
const SPARK_MAX_LENGTH_PER_METRE = 0.11;
const GLOW_MAX_SIZE_PER_METRE = 0.42;
const SPRITE_FADE_NEAR_M = 0.35;
const SPRITE_FADE_FAR_M = 1.15;

const SPRITE_VERTEX_SHADER = `
precision highp float;
attribute vec3 position;
attribute vec2 uv;
attribute vec4 world0;
attribute vec4 world1;
attribute vec4 world2;
attribute vec4 world3;
uniform mat4 viewProjection;
uniform vec3 cameraPosition;
varying vec2 vCellUv;
varying vec2 vQuadUv;
varying vec4 vColor;
varying vec3 vSide;
varying vec3 vAlong;
varying vec3 vFace;
varying float vErode;
varying float vEmissive;
varying float vSoft;
varying float vRound;
varying float vCamDist;
void main(void) {
  vec3 center = world0.xyz;
  vec3 toCam = cameraPosition - center;
  float dist = max(length(toCam), 0.001);
  vec3 face = toCam / dist;
  float width = world0.w;
  float len = width;
  vec3 along;
  vRound = 1.0;
  vec3 projected = world1.xyz - face * dot(world1.xyz, face);
  float projectedLen = length(projected);
  if (world1.w > 0.0 && projectedLen > 0.02) {
    along = projected / projectedLen;
    len = max(width, world1.w * projectedLen);
    vRound = 0.0;
  } else {
    vec3 ref = abs(face.y) > 0.98 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0);
    vec3 right = normalize(cross(ref, face));
    vec3 up = cross(face, right);
    along = up * cos(world2.x) + right * sin(world2.x);
  }
  vec3 side = cross(along, face);
  vec3 p = center + side * (position.x * width) + along * (position.y * len);
  gl_Position = viewProjection * vec4(p, 1.0);
  float frame = floor(max(0.0, world2.y) + 0.5);
  float col = mod(frame, ${GORE_ATLAS_COLS.toFixed(1)});
  float row = floor(frame / ${GORE_ATLAS_COLS.toFixed(1)});
  vCellUv = vec2((col + uv.x) / ${GORE_ATLAS_COLS.toFixed(1)}, (row + uv.y) / ${GORE_ATLAS_ROWS.toFixed(1)});
  vQuadUv = uv;
  vColor = world3;
  vSide = side;
  vAlong = along;
  vFace = face;
  vErode = world2.z;
  vEmissive = world2.w;
  vSoft = frame > 5.5 ? 1.0 : 0.0;
  vCamDist = dist;
}
`;

const FOG_GLSL = `
#ifdef FOG
uniform vec4 vFogInfos;
uniform vec3 vFogColor;
#endif
varying float vCamDist;
float fogVisibility() {
#ifdef FOG
  float d = vCamDist * vFogInfos.w;
  return clamp(vFogInfos.x < 1.5 ? exp(-d) : exp(-d * d), 0.0, 1.0);
#else
  return 1.0;
#endif
}
`;

const GOO_FRAGMENT_SHADER = `
precision highp float;
uniform sampler2D atlasSampler;
uniform vec3 lightDir;
uniform vec3 lightColor;
uniform vec3 skyColor;
uniform vec3 groundColor;
varying vec2 vCellUv;
varying vec4 vColor;
varying vec3 vSide;
varying vec3 vAlong;
varying vec3 vFace;
varying float vErode;
varying float vEmissive;
varying float vSoft;
${FOG_GLSL}
void main(void) {
  vec4 tex = texture2D(atlasSampler, vCellUv);
  float softness = mix(0.14, 0.7, vSoft);
  float alpha = smoothstep(vErode, vErode + softness, tex.a) * vColor.a;
  if (alpha < 0.012) {
    discard;
  }
  vec2 slope = (tex.rg * 2.0 - 1.0) * mix(1.9, 0.8, vSoft);
  vec3 n = normalize(vSide * slope.x + vAlong * slope.y + vFace);
  float diffuse = clamp(dot(n, -lightDir) * 0.62 + 0.38, 0.0, 1.0);
  vec3 ambient = mix(groundColor, skyColor, n.y * 0.5 + 0.5);
  float body = mix(1.25, 0.62, tex.b * (1.0 - vSoft));
  vec3 lit = vColor.rgb * (ambient + lightColor * diffuse) * body;
  vec3 h = normalize(vFace - lightDir);
  float wet = pow(max(dot(n, h), 0.0), 42.0) * (1.0 - vSoft) * tex.b;
  lit += lightColor * wet * 0.16;
  lit += vColor.rgb * vEmissive * (0.35 + 0.65 * (1.0 - tex.b));
#ifdef FOG
  lit = mix(vFogColor, lit, fogVisibility());
#endif
  gl_FragColor = vec4(lit, alpha);
}
`;

const DECAL_VERTEX_SHADER = `
precision highp float;
attribute vec3 position;
attribute vec2 uv;
attribute vec4 world0;
attribute vec4 world1;
attribute vec4 world2;
attribute vec4 world3;
attribute vec4 aDecalColor;
attribute vec4 aDecalShape;
uniform mat4 viewProjection;
uniform vec3 cameraPosition;
varying vec2 vCellUv;
varying vec4 vColor;
varying vec3 vSide;
varying vec3 vAlong;
varying vec3 vUp;
varying vec3 vToCam;
varying float vErode;
varying float vEmissive;
varying float vCamDist;
void main(void) {
  vec4 p = mat4(world0, world1, world2, world3) * vec4(position, 1.0);
  gl_Position = viewProjection * p;
  float frame = floor(aDecalShape.x + 0.5);
  vec2 cell = vec2(mod(frame, ${GORE_ATLAS_COLS.toFixed(1)}), floor(frame / ${GORE_ATLAS_COLS.toFixed(1)}));
  vCellUv = (cell + uv) / vec2(${GORE_ATLAS_COLS.toFixed(1)}, ${GORE_ATLAS_ROWS.toFixed(1)});
  vColor = aDecalColor;
  vSide = normalize(world0.xyz);
  vUp = normalize(world1.xyz);
  vAlong = normalize(world2.xyz);
  vToCam = cameraPosition - p.xyz;
  vCamDist = length(vToCam);
  vErode = aDecalShape.y;
  vEmissive = aDecalShape.z;
}
`;

const DECAL_FRAGMENT_SHADER = `
precision highp float;
uniform sampler2D atlasSampler;
uniform vec3 lightDir;
uniform vec3 lightColor;
uniform vec3 skyColor;
uniform vec3 groundColor;
varying vec2 vCellUv;
varying vec4 vColor;
varying vec3 vSide;
varying vec3 vAlong;
varying vec3 vUp;
varying vec3 vToCam;
varying float vErode;
varying float vEmissive;
${FOG_GLSL}
void main(void) {
  vec4 tex = texture2D(atlasSampler, vCellUv);
  float cover = smoothstep(vErode, vErode + 0.12, tex.a);
  float alpha = cover * vColor.a;
  if (alpha < 0.012) {
    discard;
  }
  vec2 slope = (tex.rg * 2.0 - 1.0) * 1.1;
  vec3 n = normalize(vSide * slope.x + vAlong * slope.y + vUp);
  vec3 view = normalize(vToCam);
  float diffuse = max(dot(n, -lightDir), 0.0);
  float body = mix(1.2, 0.7, smoothstep(0.2, 0.85, tex.b));
  vec3 lit = vColor.rgb * (skyColor + lightColor * diffuse) * body;
  float wet = pow(max(dot(n, normalize(view - lightDir)), 0.0), 60.0);
  float sheen = pow(1.0 - max(dot(n, view), 0.0), 4.0);
  lit += (lightColor * wet * 0.14 + skyColor * sheen * 0.16) * smoothstep(0.25, 0.7, tex.b);
  lit += vColor.rgb * vEmissive * tex.b;
#ifdef FOG
  lit = mix(vFogColor, lit, fogVisibility());
#endif
  gl_FragColor = vec4(lit, alpha);
}
`;

const SPARK_FRAGMENT_SHADER = `
precision highp float;
varying vec2 vQuadUv;
varying vec4 vColor;
varying float vRound;
${FOG_GLSL}
void main(void) {
  vec2 q = vQuadUv * 2.0 - 1.0;
  float across = 1.0 - abs(q.x);
  float streak = across * across * smoothstep(0.0, 0.7, vQuadUv.y) * smoothstep(1.0, 0.86, vQuadUv.y);
  float glow = max(0.0, 1.0 - dot(q, q));
  float shape = mix(streak, glow * glow * glow, vRound);
  float alpha = shape * vColor.a * fogVisibility();
  if (alpha < 0.008) {
    discard;
  }
  vec3 hot = mix(vColor.rgb, vec3(1.0, 0.95, 0.85), shape * shape * 0.55 * (1.0 - vRound));
  gl_FragColor = vec4(hot, alpha);
}
`;

let spriteShadersRegistered = false;

function ensureSpriteShadersRegistered(): void {
  if (spriteShadersRegistered) {
    return;
  }
  Effect.ShadersStore["sludgeSpriteVertexShader"] = SPRITE_VERTEX_SHADER;
  Effect.ShadersStore["sludgeGooFragmentShader"] = GOO_FRAGMENT_SHADER;
  Effect.ShadersStore["sludgeSparkFragmentShader"] = SPARK_FRAGMENT_SHADER;
  Effect.ShadersStore["sludgeDecalVertexShader"] = DECAL_VERTEX_SHADER;
  Effect.ShadersStore["sludgeDecalFragmentShader"] = DECAL_FRAGMENT_SHADER;
  spriteShadersRegistered = true;
}

/** 0 right at the lens, 1 from about a metre out: nothing may paste itself over the screen. */
export function nearCameraFade(distance: number): number {
  const t = (distance - SPRITE_FADE_NEAR_M) / (SPRITE_FADE_FAR_M - SPRITE_FADE_NEAR_M);
  const c = t <= 0 ? 0 : t >= 1 ? 1 : t;
  return c * c * (3 - 2 * c);
}

export interface SpriteLighting {
  readonly directionToGround: Vector3;
  readonly lightColor: Color3;
  readonly skyColor: Color3;
  readonly groundColor: Color3;
}

function applySpriteLighting(material: ShaderMaterial, lighting: SpriteLighting): void {
  material.setVector3("lightDir", lighting.directionToGround);
  material.setColor3("lightColor", lighting.lightColor);
  material.setColor3("skyColor", lighting.skyColor);
  material.setColor3("groundColor", lighting.groundColor);
}

const LIGHTING_UNIFORMS = ["lightDir", "lightColor", "skyColor", "groundColor"] as const;

export class SpriteBatch {
  readonly mesh: Mesh;
  readonly material: ShaderMaterial;
  readonly capacity: number;
  readonly data: Float32Array;
  private readonly kind: SpriteBatchKind;
  private count = 0;
  private camX = 0;
  private camY = 0;
  private camZ = 0;
  private hasCam = false;

  constructor(
    scene: Scene,
    name: string,
    kind: SpriteBatchKind,
    capacity: number,
    parent: TransformNode,
    atlas: BaseTexture | null,
  ) {
    ensureSpriteShadersRegistered();
    this.kind = kind;
    this.capacity = capacity;
    this.data = new Float32Array(capacity * SPRITE_STRIDE);
    const isGoo = kind === "goo";
    const uniforms = ["viewProjection", "cameraPosition"];
    if (isGoo) {
      uniforms.push(...LIGHTING_UNIFORMS);
    }
    this.material = new ShaderMaterial(
      `${name}-mat`,
      scene,
      { vertex: "sludgeSprite", fragment: isGoo ? "sludgeGoo" : "sludgeSpark" },
      {
        attributes: ["position", "uv", "world0", "world1", "world2", "world3"],
        uniforms,
        samplers: isGoo && atlas ? ["atlasSampler"] : [],
        needAlphaBlending: true,
      },
    );
    if (isGoo && atlas) {
      this.material.setTexture("atlasSampler", atlas);
    }
    this.material.backFaceCulling = false;
    this.material.disableDepthWrite = true;
    this.material.alphaMode = isGoo ? Constants.ALPHA_COMBINE : Constants.ALPHA_ADD;

    this.mesh = CreatePlane(`${name}-batch`, { size: 1 }, scene);
    this.mesh.parent = parent;
    this.mesh.material = this.material;
    this.mesh.isPickable = false;
    this.mesh.thinInstanceEnablePicking = false;
    this.mesh.doNotSyncBoundingInfo = true;
    this.mesh.thinInstanceSetBuffer("matrix", this.data, SPRITE_STRIDE, false);
    this.mesh.thinInstanceCount = 0;
    this.mesh.setEnabled(false);
  }

  get activeCount(): number {
    return this.count;
  }

  setLighting(lighting: SpriteLighting): void {
    if (this.kind === "goo") {
      applySpriteLighting(this.material, lighting);
    }
  }

  begin(camera: Vector3 | null): void {
    this.count = 0;
    this.hasCam = camera !== null;
    if (camera) {
      this.camX = camera.x;
      this.camY = camera.y;
      this.camZ = camera.z;
    }
  }

  /**
   * Adds one sprite. `length` 0 draws an unstretched sprite turned by `roll`; otherwise the sprite
   * is stretched along the (unit) axis. Size is capped relative to camera distance and the sprite
   * fades out at the lens. Returns false when full or fully faded.
   */
  push(
    x: number,
    y: number,
    z: number,
    width: number,
    axisX: number,
    axisY: number,
    axisZ: number,
    length: number,
    roll: number,
    frame: number,
    erode: number,
    emissive: number,
    r: number,
    g: number,
    b: number,
    alpha: number,
  ): boolean {
    if (this.count >= this.capacity) {
      return false;
    }
    let w = width;
    let l = length;
    let a = alpha;
    if (this.hasCam) {
      const dist = Math.hypot(this.camX - x, this.camY - y, this.camZ - z);
      a *= nearCameraFade(dist);
      if (this.kind === "goo") {
        const cap = dist * GOO_MAX_SIZE_PER_METRE;
        w = Math.min(w, cap);
        l = Math.min(l, cap);
      } else if (l > 0) {
        w = Math.min(w, dist * SPARK_MAX_WIDTH_PER_METRE);
        l = Math.min(l, dist * SPARK_MAX_LENGTH_PER_METRE);
      } else {
        w = Math.min(w, dist * GLOW_MAX_SIZE_PER_METRE);
      }
    }
    if (a < 0.012 || w < 1e-4) {
      return false;
    }
    const o = this.count * SPRITE_STRIDE;
    const d = this.data;
    d[o] = x;
    d[o + 1] = y;
    d[o + 2] = z;
    d[o + 3] = w;
    d[o + 4] = axisX;
    d[o + 5] = axisY;
    d[o + 6] = axisZ;
    d[o + 7] = l;
    d[o + 8] = roll;
    d[o + 9] = frame;
    d[o + 10] = erode;
    d[o + 11] = emissive;
    d[o + 12] = r;
    d[o + 13] = g;
    d[o + 14] = b;
    d[o + 15] = a;
    this.count += 1;
    return true;
  }

  commit(): void {
    const mesh = this.mesh;
    if (this.count > 0) {
      mesh.thinInstanceCount = this.count;
      mesh.alwaysSelectAsActiveMesh = true;
      if (!mesh.isEnabled()) {
        mesh.setEnabled(true);
      }
      mesh.thinInstanceBufferUpdated("matrix");
    } else if (mesh.isEnabled()) {
      mesh.thinInstanceCount = 0;
      mesh.alwaysSelectAsActiveMesh = false;
      mesh.setEnabled(false);
    }
  }

  clear(): void {
    this.count = 0;
    this.commit();
  }

  dispose(): void {
    this.mesh.dispose();
    this.material.dispose();
  }
}

/**
 * A batch of world-space sprites has one mesh and so one place in the back-to-front sort. Left at
 * the mesh origin, whole explosions and dust clouds sort behind the alpha-blended road and vanish
 * under it; pinned at the eye they draw after it. A higher `order` draws earlier.
 */
export function pinSortCenterToEye(mesh: Mesh, eye: Readonly<Vector3>, order: number): void {
  mesh
    .getBoundingInfo()
    .boundingSphere.centerWorld.copyFromFloats(eye.x, eye.y + order * 0.01, eye.z);
}

/** Ground splats (blood, bile, slam cracks) from the same atlas, aligned to the terrain. */
export class DecalBatch {
  readonly mesh: Mesh;
  readonly material: ShaderMaterial;
  readonly capacity: number;
  readonly matrices: Float32Array;
  readonly colors: Float32Array;
  readonly shapes: Float32Array;
  private count = 0;

  constructor(
    scene: Scene,
    name: string,
    capacity: number,
    parent: TransformNode,
    atlas: BaseTexture | null,
  ) {
    ensureSpriteShadersRegistered();
    this.capacity = capacity;
    this.matrices = new Float32Array(capacity * 16);
    this.colors = new Float32Array(capacity * 4);
    this.shapes = new Float32Array(capacity * 4);
    this.material = new ShaderMaterial(
      `${name}-mat`,
      scene,
      { vertex: "sludgeDecal", fragment: "sludgeDecal" },
      {
        attributes: [
          "position",
          "uv",
          "world0",
          "world1",
          "world2",
          "world3",
          "aDecalColor",
          "aDecalShape",
        ],
        uniforms: ["viewProjection", "cameraPosition", ...LIGHTING_UNIFORMS],
        samplers: atlas ? ["atlasSampler"] : [],
        needAlphaBlending: true,
      },
    );
    if (atlas) {
      this.material.setTexture("atlasSampler", atlas);
    }
    this.material.backFaceCulling = false;
    this.material.disableDepthWrite = true;
    this.material.alphaMode = Constants.ALPHA_COMBINE;
    // A negative offset also puts splats in the ground-decal sort layer: over the alpha-blended
    // road, under every other transparent effect.
    this.material.zOffset = -2;
    this.material.zOffsetUnits = -120;

    this.mesh = CreateGround(`${name}-batch`, { width: 1, height: 1, subdivisions: 1 }, scene);
    this.mesh.parent = parent;
    this.mesh.material = this.material;
    this.mesh.isPickable = false;
    this.mesh.thinInstanceEnablePicking = false;
    this.mesh.doNotSyncBoundingInfo = true;
    this.mesh.thinInstanceSetBuffer("matrix", this.matrices, 16, false);
    this.mesh.thinInstanceSetBuffer("aDecalColor", this.colors, 4, false);
    this.mesh.thinInstanceSetBuffer("aDecalShape", this.shapes, 4, false);
    this.mesh.thinInstanceCount = 0;
    this.mesh.setEnabled(false);
  }

  get activeCount(): number {
    return this.count;
  }

  setLighting(lighting: SpriteLighting): void {
    applySpriteLighting(this.material, lighting);
  }

  begin(): void {
    this.count = 0;
  }

  /** `orientation` turns +Y to the ground normal; a negative width mirrors the splat. */
  push(
    x: number,
    y: number,
    z: number,
    orientation: Readonly<QuaternionLike>,
    width: number,
    depth: number,
    frame: number,
    erode: number,
    emissive: number,
    r: number,
    g: number,
    b: number,
    alpha: number,
  ): boolean {
    if (this.count >= this.capacity) {
      return false;
    }
    const { x: qx, y: qy, z: qz, w: qw } = orientation;
    const o = this.count * 16;
    const m = this.matrices;
    m[o] = (1 - 2 * (qy * qy + qz * qz)) * width;
    m[o + 1] = 2 * (qx * qy + qz * qw) * width;
    m[o + 2] = 2 * (qx * qz - qy * qw) * width;
    m[o + 3] = 0;
    m[o + 4] = 2 * (qx * qy - qz * qw);
    m[o + 5] = 1 - 2 * (qx * qx + qz * qz);
    m[o + 6] = 2 * (qy * qz + qx * qw);
    m[o + 7] = 0;
    m[o + 8] = 2 * (qx * qz + qy * qw) * depth;
    m[o + 9] = 2 * (qy * qz - qx * qw) * depth;
    m[o + 10] = (1 - 2 * (qx * qx + qy * qy)) * depth;
    m[o + 11] = 0;
    m[o + 12] = x;
    m[o + 13] = y;
    m[o + 14] = z;
    m[o + 15] = 1;
    const c = this.count * 4;
    this.colors[c] = r;
    this.colors[c + 1] = g;
    this.colors[c + 2] = b;
    this.colors[c + 3] = alpha;
    this.shapes[c] = frame;
    this.shapes[c + 1] = erode;
    this.shapes[c + 2] = emissive;
    this.shapes[c + 3] = 0;
    this.count += 1;
    return true;
  }

  commit(): void {
    const mesh = this.mesh;
    if (this.count > 0) {
      mesh.thinInstanceCount = this.count;
      mesh.alwaysSelectAsActiveMesh = true;
      if (!mesh.isEnabled()) {
        mesh.setEnabled(true);
      }
      mesh.thinInstanceBufferUpdated("matrix");
      mesh.thinInstanceBufferUpdated("aDecalColor");
      mesh.thinInstanceBufferUpdated("aDecalShape");
    } else if (mesh.isEnabled()) {
      mesh.thinInstanceCount = 0;
      mesh.alwaysSelectAsActiveMesh = false;
      mesh.setEnabled(false);
    }
  }

  clear(): void {
    this.count = 0;
    this.commit();
  }

  dispose(): void {
    this.mesh.dispose();
    this.material.dispose();
  }
}

interface QuaternionLike {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly w: number;
}

function hash3(x: number, y: number, z: number, seed: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7 + z * 74.7 + seed * 19.19) * 43758.5453;
  return n - Math.floor(n);
}

/** Smooth 3D value noise in 0..1. */
function valueNoise3(x: number, y: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fy = y - iy;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const uz = fz * fz * (3 - 2 * fz);
  const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
  const corner = (dx: number, dy: number, dz: number): number =>
    hash3(ix + dx, iy + dy, iz + dz, seed);
  return mix(
    mix(mix(corner(0, 0, 0), corner(1, 0, 0), ux), mix(corner(0, 1, 0), corner(1, 1, 0), ux), uy),
    mix(mix(corner(0, 0, 1), corner(1, 0, 1), ux), mix(corner(0, 1, 1), corner(1, 1, 1), ux), uy),
    uz,
  );
}

export interface LumpOptions {
  readonly seed: number;
  /** Icosphere subdivisions: 1 = 80 triangles, 2 = 320, 3 = 1280. */
  readonly subdivisions: number;
  /** Displacement strength relative to the radius (0.5). */
  readonly roughness: number;
  /** Noise frequency of the lumps. */
  readonly frequency: number;
  /** Depth of the creases between lobes; low values give smooth, runny lobes. Default 0.45. */
  readonly creaseDepth?: number;
  /** Colour of a vertex from its crevice depth (0 = peak, 1 = deepest) and a second noise value. */
  readonly colorAt: (crevice: number, noise: number, out: Color3) => void;
}

/** Irregular lump (unit diameter, welded vertices, smooth normals, vertex colours). */
export function buildLumpVertexData(options: LumpOptions): VertexData {
  const phi = (1 + Math.sqrt(5)) / 2;
  const dirs: number[] = [];
  const pushDir = (x: number, y: number, z: number): number => {
    const inv = 1 / Math.hypot(x, y, z);
    dirs.push(x * inv, y * inv, z * inv);
    return dirs.length / 3 - 1;
  };
  for (const s of [1, -1]) {
    for (const p of [phi, -phi]) {
      pushDir(s, p, 0);
      pushDir(0, s, p);
      pushDir(p, 0, s);
    }
  }
  // Faces of the icosahedron: every vertex triple at mutual edge distance.
  let faces: number[] = [];
  const edgeLen = 2 / Math.hypot(1, phi);
  const isEdge = (a: number, b: number): boolean => {
    const dx = (dirs[a * 3] ?? 0) - (dirs[b * 3] ?? 0);
    const dy = (dirs[a * 3 + 1] ?? 0) - (dirs[b * 3 + 1] ?? 0);
    const dz = (dirs[a * 3 + 2] ?? 0) - (dirs[b * 3 + 2] ?? 0);
    return Math.abs(Math.hypot(dx, dy, dz) - edgeLen) < 1e-3;
  };
  const windOutward = (a: number, b: number, c: number): void => {
    const ax = dirs[a * 3] ?? 0;
    const ay = dirs[a * 3 + 1] ?? 0;
    const az = dirs[a * 3 + 2] ?? 0;
    const ux = (dirs[b * 3] ?? 0) - ax;
    const uy = (dirs[b * 3 + 1] ?? 0) - ay;
    const uz = (dirs[b * 3 + 2] ?? 0) - az;
    const vx = (dirs[c * 3] ?? 0) - ax;
    const vy = (dirs[c * 3 + 1] ?? 0) - ay;
    const vz = (dirs[c * 3 + 2] ?? 0) - az;
    const facing = (uy * vz - uz * vy) * ax + (uz * vx - ux * vz) * ay + (ux * vy - uy * vx) * az;
    // Babylon is left-handed: front faces wind clockwise seen from outside.
    if (facing > 0) {
      faces.push(a, c, b);
    } else {
      faces.push(a, b, c);
    }
  };
  for (let a = 0; a < 12; a += 1) {
    for (let b = a + 1; b < 12; b += 1) {
      if (!isEdge(a, b)) continue;
      for (let c = b + 1; c < 12; c += 1) {
        if (isEdge(a, c) && isEdge(b, c)) {
          windOutward(a, b, c);
        }
      }
    }
  }
  for (let s = 0; s < options.subdivisions; s += 1) {
    const next: number[] = [];
    const midpoints = new Map<number, number>();
    const midpoint = (a: number, b: number): number => {
      const key = Math.min(a, b) * 65536 + Math.max(a, b);
      const cached = midpoints.get(key);
      if (cached !== undefined) {
        return cached;
      }
      const idx = pushDir(
        (dirs[a * 3] ?? 0) + (dirs[b * 3] ?? 0),
        (dirs[a * 3 + 1] ?? 0) + (dirs[b * 3 + 1] ?? 0),
        (dirs[a * 3 + 2] ?? 0) + (dirs[b * 3 + 2] ?? 0),
      );
      midpoints.set(key, idx);
      return idx;
    };
    for (let f = 0; f < faces.length; f += 3) {
      const a = faces[f] ?? 0;
      const b = faces[f + 1] ?? 0;
      const c = faces[f + 2] ?? 0;
      const ab = midpoint(a, b);
      const bc = midpoint(b, c);
      const ca = midpoint(c, a);
      next.push(a, ab, ca, b, bc, ab, c, ca, bc, ab, bc, ca);
    }
    faces = next;
  }

  const positions: number[] = [];
  const colors: number[] = [];
  const uvs: number[] = [];
  const scratch = new Color3();
  const { seed, roughness, frequency, creaseDepth = 0.45 } = options;
  for (let i = 0; i < dirs.length; i += 3) {
    const x = dirs[i] ?? 0;
    const y = dirs[i + 1] ?? 0;
    const z = dirs[i + 2] ?? 0;
    const big = valueNoise3(x * frequency + 7, y * frequency + 3, z * frequency + 5, seed);
    const fine = valueNoise3(
      x * frequency * 2.7,
      y * frequency * 2.7,
      z * frequency * 2.7,
      seed + 3,
    );
    // Ridged noise: thin deep creases between rounded lobes.
    const crease = 1 - Math.abs(fine * 2 - 1);
    const radius = 0.5 * (1 - roughness + roughness * (big * 1.35 + (1 - crease) * creaseDepth));
    positions.push(x * radius, y * radius, z * radius);
    uvs.push(Math.atan2(z, x) / (Math.PI * 2) + 0.5, y * 0.5 + 0.5);
    options.colorAt(crease, big, scratch);
    colors.push(scratch.r, scratch.g, scratch.b, 1);
  }
  const normals: number[] = [];
  VertexData.ComputeNormals(positions, faces, normals);
  const data = new VertexData();
  data.positions = positions;
  data.indices = faces;
  data.normals = normals;
  data.uvs = uvs;
  data.colors = colors;
  return data;
}
