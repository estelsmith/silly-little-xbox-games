const GLB_MAGIC = 0x46546c67; // "glTF"
const GLB_JSON_CHUNK = 0x4e4f534a; // "JSON"
const GLB_BIN_CHUNK = 0x004e4942; // "BIN\0"
const KTX2_MAGIC: readonly number[] = [
  0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a,
];
const PNG_MAGIC: readonly number[] = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const RASTER_IMAGE_MIMES: ReadonlySet<string> = new Set(["image/png", "image/jpeg", "image/webp"]);
const MIPMAP_VRAM_FACTOR = 4 / 3;

type Vec3 = readonly [number, number, number];
type Mat4 = readonly [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];

interface GltfAccessor {
  readonly count?: number;
  readonly min?: readonly number[];
  readonly max?: readonly number[];
}

interface GltfPrimitive {
  readonly attributes?: Readonly<Record<string, number>>;
  readonly indices?: number;
  readonly mode?: number;
}

interface GltfMesh {
  readonly name?: string;
  readonly primitives?: readonly GltfPrimitive[];
}

interface GltfNode {
  readonly name?: string;
  readonly mesh?: number;
  readonly children?: readonly number[];
  readonly matrix?: readonly number[];
  readonly translation?: readonly number[];
  readonly rotation?: readonly number[];
  readonly scale?: readonly number[];
}

interface GltfScene {
  readonly nodes?: readonly number[];
}

interface GltfAnimation {
  readonly name?: string;
}

interface GltfBuffer {
  readonly byteLength?: number;
  readonly uri?: string;
}

interface GltfBufferView {
  readonly buffer?: number;
  readonly byteOffset?: number;
  readonly byteLength?: number;
}

interface GltfImage {
  readonly name?: string;
  readonly uri?: string;
  readonly mimeType?: string;
  readonly bufferView?: number;
}

interface GltfDocument {
  readonly asset?: { readonly version?: string; readonly generator?: string };
  readonly extensionsUsed?: readonly string[];
  readonly extensionsRequired?: readonly string[];
  readonly scene?: number;
  readonly scenes?: readonly GltfScene[];
  readonly nodes?: readonly GltfNode[];
  readonly meshes?: readonly GltfMesh[];
  readonly accessors?: readonly GltfAccessor[];
  readonly buffers?: readonly GltfBuffer[];
  readonly bufferViews?: readonly GltfBufferView[];
  readonly images?: readonly GltfImage[];
  readonly materials?: readonly unknown[];
  readonly textures?: readonly unknown[];
  readonly animations?: readonly GltfAnimation[];
}

interface GlbBounds {
  readonly min: Vec3;
  readonly max: Vec3;
  readonly width: number;
  readonly height: number;
  readonly depth: number;
}

export interface GlbInspection {
  readonly version: string;
  readonly byteLength: number;
  readonly meshCount: number;
  readonly primitiveCount: number;
  readonly triangleCount: number;
  readonly vertexCount: number;
  readonly sceneTriangleCount: number;
  readonly sceneVertexCount: number;
  readonly materialCount: number;
  readonly textureCount: number;
  readonly ktx2TextureCount: number;
  readonly rasterTextureCount: number;
  readonly usesKhrTextureBasisu: boolean;
  readonly maxTextureDimension: number;
  readonly estimatedTextureVramBytes: number;
  readonly nodeCount: number;
  readonly animationNames: readonly string[];
  readonly nodeNames: readonly string[];
  readonly bounds: GlbBounds;
}

export interface GlbBudgetOptions {
  readonly label: string;
  readonly maxTriangles: number;
  readonly maxBytes: number;
  readonly maxMaterials: number;
  readonly maxTextureDimension?: number;
  readonly maxVramBytes?: number;
  readonly requiredAnimations?: readonly string[];
  readonly requireKtx2?: boolean;
}

const IDENTITY_MAT4: Mat4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

function multiplyMat4(a: Mat4, b: Mat4): Mat4 {
  const out = new Array<number>(16).fill(0);
  for (let col = 0; col < 4; col += 1) {
    for (let row = 0; row < 4; row += 1) {
      let sum = 0;
      for (let k = 0; k < 4; k += 1) {
        sum += (a[k * 4 + row] ?? 0) * (b[col * 4 + k] ?? 0);
      }
      out[col * 4 + row] = sum;
    }
  }
  return out as unknown as Mat4;
}

function composeTrsMat4(node: GltfNode): Mat4 {
  if (Array.isArray(node.matrix) && node.matrix.length === 16) {
    return node.matrix as unknown as Mat4;
  }

  const tx = node.translation?.[0] ?? 0;
  const ty = node.translation?.[1] ?? 0;
  const tz = node.translation?.[2] ?? 0;

  const qx = node.rotation?.[0] ?? 0;
  const qy = node.rotation?.[1] ?? 0;
  const qz = node.rotation?.[2] ?? 0;
  const qw = node.rotation?.[3] ?? 1;

  const sx = node.scale?.[0] ?? 1;
  const sy = node.scale?.[1] ?? 1;
  const sz = node.scale?.[2] ?? 1;

  const x2 = qx + qx;
  const y2 = qy + qy;
  const z2 = qz + qz;
  const xx = qx * x2;
  const xy = qx * y2;
  const xz = qx * z2;
  const yy = qy * y2;
  const yz = qy * z2;
  const zz = qz * z2;
  const wx = qw * x2;
  const wy = qw * y2;
  const wz = qw * z2;

  return [
    (1 - (yy + zz)) * sx,
    (xy + wz) * sx,
    (xz - wy) * sx,
    0,
    (xy - wz) * sy,
    (1 - (xx + zz)) * sy,
    (yz + wx) * sy,
    0,
    (xz + wy) * sz,
    (yz - wx) * sz,
    (1 - (xx + yy)) * sz,
    0,
    tx,
    ty,
    tz,
    1,
  ];
}

function transformPoint(m: Mat4, x: number, y: number, z: number): Vec3 {
  return [
    m[0] * x + m[4] * y + m[8] * z + m[12],
    m[1] * x + m[5] * y + m[9] * z + m[13],
    m[2] * x + m[6] * y + m[10] * z + m[14],
  ];
}

function roundMetric(value: number): number {
  const rounded = Math.round(value * 1000) / 1000;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function parseKtx2Dimensions(
  bytes: Uint8Array,
): { readonly width: number; readonly height: number } | null {
  if (bytes.byteLength < 28) {
    return null;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = view.getUint32(20, true);
  const height = view.getUint32(24, true);
  if (width === 0 || height === 0) {
    return null;
  }
  return { width, height };
}

function parsePngDimensions(
  bytes: Uint8Array,
): { readonly width: number; readonly height: number } | null {
  if (bytes.byteLength < 24) {
    return null;
  }
  for (let i = 0; i < PNG_MAGIC.length; i += 1) {
    if (bytes[i] !== PNG_MAGIC[i]) {
      return null;
    }
  }
  // Check IHDR chunk type at bytes 12..15
  if (bytes[12] !== 0x49 || bytes[13] !== 0x48 || bytes[14] !== 0x44 || bytes[15] !== 0x52) {
    return null;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = view.getUint32(16, false);
  const height = view.getUint32(20, false);
  if (width === 0 || height === 0) {
    return null;
  }
  return { width, height };
}

function parseJpegDimensions(
  bytes: Uint8Array,
): { readonly width: number; readonly height: number } | null {
  if (bytes.byteLength < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    return null;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 2;
  while (offset + 1 < bytes.byteLength) {
    if (bytes[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    while (offset < bytes.byteLength && bytes[offset] === 0xff) {
      offset += 1;
    }
    if (offset >= bytes.byteLength) {
      break;
    }
    const marker = bytes[offset] ?? 0;
    offset += 1;

    if (marker === 0xd9 || marker === 0xda) {
      break;
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
      continue;
    }
    if (offset + 2 > bytes.byteLength) {
      break;
    }
    const segmentLength = view.getUint16(offset, false);
    if (segmentLength < 2 || offset + segmentLength > bytes.byteLength) {
      break;
    }

    const isSof =
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf);
    if (isSof && segmentLength >= 7) {
      const height = view.getUint16(offset + 3, false);
      const width = view.getUint16(offset + 5, false);
      if (width > 0 && height > 0) {
        return { width, height };
      }
      return null;
    }
    offset += segmentLength;
  }
  return null;
}

function parseWebpDimensions(
  bytes: Uint8Array,
): { readonly width: number; readonly height: number } | null {
  if (bytes.byteLength < 30) {
    return null;
  }
  if (
    bytes[0] !== 0x52 ||
    bytes[1] !== 0x49 ||
    bytes[2] !== 0x46 ||
    bytes[3] !== 0x46 ||
    bytes[8] !== 0x57 ||
    bytes[9] !== 0x45 ||
    bytes[10] !== 0x42 ||
    bytes[11] !== 0x50
  ) {
    return null;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const chunk = String.fromCharCode(bytes[12] ?? 0, bytes[13] ?? 0, bytes[14] ?? 0, bytes[15] ?? 0);
  if (chunk === "VP8X" && bytes.byteLength >= 30) {
    const width = 1 + ((bytes[24] ?? 0) | ((bytes[25] ?? 0) << 8) | ((bytes[26] ?? 0) << 16));
    const height = 1 + ((bytes[27] ?? 0) | ((bytes[28] ?? 0) << 8) | ((bytes[29] ?? 0) << 16));
    return { width, height };
  }
  if (chunk === "VP8L" && bytes.byteLength >= 25) {
    const bits = view.getUint32(21, true);
    const width = (bits & 0x3fff) + 1;
    const height = ((bits >> 14) & 0x3fff) + 1;
    return { width, height };
  }
  if (chunk === "VP8 " && bytes.byteLength >= 30) {
    const width = view.getUint16(26, true) & 0x3fff;
    const height = view.getUint16(28, true) & 0x3fff;
    if (width > 0 && height > 0) {
      return { width, height };
    }
  }
  return null;
}

function parseRasterImageDimensions(
  bytes: Uint8Array,
  mime?: string,
): { readonly width: number; readonly height: number } | null {
  if (mime === "image/png") {
    return parsePngDimensions(bytes);
  }
  if (mime === "image/jpeg") {
    return parseJpegDimensions(bytes);
  }
  if (mime === "image/webp") {
    return parseWebpDimensions(bytes);
  }
  return parsePngDimensions(bytes) ?? parseJpegDimensions(bytes) ?? parseWebpDimensions(bytes);
}

function computePrimitiveTriangles(
  primitive: GltfPrimitive,
  accessors: readonly GltfAccessor[],
): { readonly triangles: number; readonly vertices: number } {
  const posIdx = primitive.attributes?.["POSITION"];
  const posCount = posIdx !== undefined ? (accessors[posIdx]?.count ?? 0) : 0;
  const indexCount =
    primitive.indices !== undefined ? (accessors[primitive.indices]?.count ?? 0) : posCount;

  // glTF primitive modes: 4 = TRIANGLES (default), 5 = TRIANGLE_STRIP, 6 = TRIANGLE_FAN
  const mode = primitive.mode ?? 4;
  let triangles = 0;
  if (mode === 4) {
    triangles = Math.floor(indexCount / 3);
  } else if (mode === 5 || mode === 6) {
    triangles = Math.max(0, indexCount - 2);
  }

  return { triangles, vertices: posCount };
}

export function parseGlbMetadata(buffer: Uint8Array): GlbInspection {
  if (buffer.byteLength < 20) {
    throw new Error(`Invalid GLB: file too small (${String(buffer.byteLength)} bytes)`);
  }

  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  const magic = view.getUint32(0, true);
  if (magic !== GLB_MAGIC) {
    throw new Error("Invalid GLB: missing glTF binary magic header");
  }

  const glbVersion = view.getUint32(4, true);
  if (glbVersion !== 2) {
    throw new Error(
      `Invalid GLB: unsupported container version ${String(glbVersion)} (expected 2)`,
    );
  }

  const declaredLength = view.getUint32(8, true);
  if (declaredLength !== buffer.byteLength) {
    throw new Error(
      `Invalid GLB: header length (${String(declaredLength)}) does not match file size (${String(buffer.byteLength)})`,
    );
  }

  const jsonChunkLength = view.getUint32(12, true);
  const jsonChunkType = view.getUint32(16, true);
  if (jsonChunkType !== GLB_JSON_CHUNK) {
    throw new Error("Invalid GLB: first chunk is not JSON");
  }
  if (20 + jsonChunkLength > buffer.byteLength) {
    throw new Error("Invalid GLB: JSON chunk exceeds file length");
  }

  const jsonBytes = buffer.subarray(20, 20 + jsonChunkLength);
  const jsonText = new TextDecoder("utf-8").decode(jsonBytes);
  let doc: GltfDocument;
  try {
    doc = JSON.parse(jsonText) as GltfDocument;
  } catch (err) {
    throw new Error(
      `Invalid GLB: malformed JSON chunk (${err instanceof Error ? err.message : String(err)})`,
      { cause: err },
    );
  }

  const assetVersion = doc.asset?.version;
  if (typeof assetVersion !== "string" || !assetVersion.startsWith("2.")) {
    throw new Error(`Invalid GLB: unsupported glTF asset version "${String(assetVersion)}"`);
  }

  // Validate optional second BIN chunk header & embedded buffer[0].byteLength
  const binChunkOffset = 20 + jsonChunkLength;
  const embeddedBuffer = doc.buffers?.[0];
  let binDataOffset: number | null = null;
  let binDataLength = 0;
  if (binChunkOffset < buffer.byteLength) {
    if (binChunkOffset + 8 > buffer.byteLength) {
      throw new Error("Invalid GLB: truncated BIN chunk header");
    }
    const binChunkLength = view.getUint32(binChunkOffset, true);
    const binChunkType = view.getUint32(binChunkOffset + 4, true);
    if (binChunkType !== GLB_BIN_CHUNK) {
      throw new Error("Invalid GLB: second chunk is not BIN");
    }
    if (binChunkOffset + 8 + binChunkLength > buffer.byteLength) {
      throw new Error("Invalid GLB: BIN chunk exceeds file length");
    }
    if (
      embeddedBuffer?.uri === undefined &&
      typeof embeddedBuffer?.byteLength === "number" &&
      embeddedBuffer.byteLength > binChunkLength
    ) {
      throw new Error(
        `Invalid GLB: buffers[0].byteLength (${String(embeddedBuffer.byteLength)}) exceeds BIN chunk length (${String(binChunkLength)})`,
      );
    }
    binDataOffset = binChunkOffset + 8;
    binDataLength = binChunkLength;
  } else if (
    embeddedBuffer?.uri === undefined &&
    typeof embeddedBuffer?.byteLength === "number" &&
    embeddedBuffer.byteLength > 0
  ) {
    throw new Error(
      `Invalid GLB: missing BIN chunk for embedded buffers[0] (${String(embeddedBuffer.byteLength)} bytes)`,
    );
  }

  const meshes = doc.meshes ?? [];
  const accessors = doc.accessors ?? [];
  const nodes = doc.nodes ?? [];
  const materials = doc.materials ?? [];
  const textures = doc.textures ?? [];
  const images = doc.images ?? [];
  const bufferViews = doc.bufferViews ?? [];
  const animations = doc.animations ?? [];

  let ktx2TextureCount = 0;
  let rasterTextureCount = 0;
  let maxTextureDimension = 0;
  let estimatedTextureVramBytes = 0;
  for (let i = 0; i < images.length; i += 1) {
    const img = images[i];
    if (!img) continue;
    const mime = img.mimeType?.toLowerCase();
    if (mime === "image/ktx2" || img.uri?.toLowerCase().endsWith(".ktx2")) {
      ktx2TextureCount += 1;
      if (img.bufferView !== undefined) {
        const bv = bufferViews[img.bufferView];
        if (!bv || binDataOffset === null) {
          throw new Error(`Invalid GLB: KTX2 image[${String(i)}] references missing bufferView`);
        }
        const byteOffset = bv.byteOffset ?? 0;
        const byteLength = bv.byteLength ?? 0;
        if (byteLength < KTX2_MAGIC.length || byteOffset + byteLength > binDataLength) {
          throw new Error(
            `Invalid GLB: KTX2 image[${String(i)}] bufferView out of bounds (${String(byteLength)} bytes)`,
          );
        }
        const sliceOffset = binDataOffset + byteOffset;
        for (let m = 0; m < KTX2_MAGIC.length; m += 1) {
          if (buffer[sliceOffset + m] !== KTX2_MAGIC[m]) {
            throw new Error(`Invalid GLB: KTX2 image[${String(i)}] missing KTX2 magic header`);
          }
        }
        const dims = parseKtx2Dimensions(buffer.subarray(sliceOffset, sliceOffset + byteLength));
        if (dims) {
          maxTextureDimension = Math.max(maxTextureDimension, dims.width, dims.height);
          // KTX2/Basis Universal transcodes to block-compressed GPU formats (~1 byte/px for BC7/ASTC 4x4) + mipmaps.
          estimatedTextureVramBytes += Math.ceil(dims.width * dims.height * MIPMAP_VRAM_FACTOR);
        }
      }
    } else if (
      (mime !== undefined && RASTER_IMAGE_MIMES.has(mime)) ||
      img.uri !== undefined ||
      img.bufferView !== undefined
    ) {
      rasterTextureCount += 1;
      if (img.bufferView !== undefined && binDataOffset !== null) {
        const bv = bufferViews[img.bufferView];
        const byteOffset = bv?.byteOffset ?? 0;
        const byteLength = bv?.byteLength ?? 0;
        if (bv && byteLength > 0 && byteOffset + byteLength <= binDataLength) {
          const sliceOffset = binDataOffset + byteOffset;
          const dims = parseRasterImageDimensions(
            buffer.subarray(sliceOffset, sliceOffset + byteLength),
            mime,
          );
          if (dims) {
            maxTextureDimension = Math.max(maxTextureDimension, dims.width, dims.height);
            // Uncompressed raster uploads to GPU as RGBA8 (4 bytes/px) + mipmaps.
            estimatedTextureVramBytes += Math.ceil(
              dims.width * dims.height * 4 * MIPMAP_VRAM_FACTOR,
            );
          }
        }
      }
    }
  }

  const usesKhrTextureBasisu =
    Boolean(doc.extensionsUsed?.includes("KHR_texture_basisu")) ||
    Boolean(doc.extensionsRequired?.includes("KHR_texture_basisu"));

  let primitiveCount = 0;
  let triangleCount = 0;
  let vertexCount = 0;
  const meshCounts: { readonly triangles: number; readonly vertices: number }[] = [];

  for (const mesh of meshes) {
    const primitives = mesh.primitives ?? [];
    primitiveCount += primitives.length;
    let meshTris = 0;
    let meshVerts = 0;
    for (const primitive of primitives) {
      const counts = computePrimitiveTriangles(primitive, accessors);
      meshTris += counts.triangles;
      meshVerts += counts.vertices;
    }
    meshCounts.push({ triangles: meshTris, vertices: meshVerts });
    triangleCount += meshTris;
    vertexCount += meshVerts;
  }

  let sceneTriangleCount = 0;
  let sceneVertexCount = 0;

  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;

  const includeMeshBounds = (meshIndex: number, worldMatrix: Mat4): void => {
    const mesh = meshes[meshIndex];
    if (!mesh) return;
    for (const primitive of mesh.primitives ?? []) {
      const posIdx = primitive.attributes?.["POSITION"];
      if (posIdx === undefined) continue;
      const accessor = accessors[posIdx];
      if (!accessor?.min || !accessor.max || accessor.min.length < 3 || accessor.max.length < 3) {
        continue;
      }
      const ax0 = accessor.min[0] ?? 0;
      const ay0 = accessor.min[1] ?? 0;
      const az0 = accessor.min[2] ?? 0;
      const ax1 = accessor.max[0] ?? 0;
      const ay1 = accessor.max[1] ?? 0;
      const az1 = accessor.max[2] ?? 0;

      const xs = [ax0, ax1];
      const ys = [ay0, ay1];
      const zs = [az0, az1];
      for (const cx of xs) {
        for (const cy of ys) {
          for (const cz of zs) {
            const [wx, wy, wz] = transformPoint(worldMatrix, cx, cy, cz);
            if (wx < minX) minX = wx;
            if (wy < minY) minY = wy;
            if (wz < minZ) minZ = wz;
            if (wx > maxX) maxX = wx;
            if (wy > maxY) maxY = wy;
            if (wz > maxZ) maxZ = wz;
          }
        }
      }
    }
  };

  const includeMeshInstance = (meshIndex: number, worldMatrix: Mat4): void => {
    const counts = meshCounts[meshIndex];
    if (counts) {
      sceneTriangleCount += counts.triangles;
      sceneVertexCount += counts.vertices;
    }
    includeMeshBounds(meshIndex, worldMatrix);
  };

  const visitNode = (nodeIndex: number, parentMatrix: Mat4, visited: Set<number>): void => {
    if (visited.has(nodeIndex)) return;
    const node = nodes[nodeIndex];
    if (!node) return;
    visited.add(nodeIndex);
    const localMatrix = composeTrsMat4(node);
    const worldMatrix = multiplyMat4(parentMatrix, localMatrix);
    if (node.mesh !== undefined) {
      includeMeshInstance(node.mesh, worldMatrix);
    }
    for (const childIndex of node.children ?? []) {
      visitNode(childIndex, worldMatrix, visited);
    }
  };

  const sceneIndex = doc.scene ?? 0;
  const activeScene = doc.scenes?.[sceneIndex];
  if (activeScene?.nodes && activeScene.nodes.length > 0) {
    const visited = new Set<number>();
    for (const rootIdx of activeScene.nodes) {
      visitNode(rootIdx, IDENTITY_MAT4, visited);
    }
  } else if (nodes.length > 0) {
    const childSet = new Set<number>();
    for (const node of nodes) {
      for (const child of node.children ?? []) {
        childSet.add(child);
      }
    }
    const visited = new Set<number>();
    for (let i = 0; i < nodes.length; i += 1) {
      if (!childSet.has(i)) {
        visitNode(i, IDENTITY_MAT4, visited);
      }
    }
  } else {
    for (let i = 0; i < meshes.length; i += 1) {
      includeMeshInstance(i, IDENTITY_MAT4);
    }
  }

  const hasBounds = Number.isFinite(minX) && Number.isFinite(maxX);
  const bounds: GlbBounds = hasBounds
    ? {
        min: [roundMetric(minX), roundMetric(minY), roundMetric(minZ)],
        max: [roundMetric(maxX), roundMetric(maxY), roundMetric(maxZ)],
        width: roundMetric(maxX - minX),
        height: roundMetric(maxY - minY),
        depth: roundMetric(maxZ - minZ),
      }
    : {
        min: [0, 0, 0],
        max: [0, 0, 0],
        width: 0,
        height: 0,
        depth: 0,
      };

  const animationNames = animations
    .map((anim, index) => anim.name ?? `animation_${String(index)}`)
    .sort();
  const nodeNames = nodes
    .map((node) => node.name)
    .filter((name): name is string => typeof name === "string" && name.length > 0);

  return {
    version: assetVersion,
    byteLength: buffer.byteLength,
    meshCount: meshes.length,
    primitiveCount,
    triangleCount,
    vertexCount,
    sceneTriangleCount,
    sceneVertexCount,
    materialCount: materials.length,
    textureCount: textures.length,
    ktx2TextureCount,
    rasterTextureCount,
    usesKhrTextureBasisu,
    maxTextureDimension,
    estimatedTextureVramBytes,
    nodeCount: nodes.length,
    animationNames,
    nodeNames,
    bounds,
  };
}

export function auditGlbBudgets(
  inspection: GlbInspection,
  options: GlbBudgetOptions,
): readonly string[] {
  const errors: string[] = [];
  const { label } = options;

  const effectiveTriangles = Math.max(inspection.triangleCount, inspection.sceneTriangleCount);
  if (inspection.meshCount === 0 || effectiveTriangles === 0) {
    errors.push(`${label}: exported GLB contains no mesh triangles`);
  }
  if (effectiveTriangles > options.maxTriangles) {
    errors.push(
      `${label}: triangle count ${String(effectiveTriangles)} exceeds maxTriangles budget (${String(options.maxTriangles)})`,
    );
  }
  if (inspection.byteLength > options.maxBytes) {
    errors.push(
      `${label}: compiled size ${String(inspection.byteLength)} bytes exceeds maxBytes budget (${String(options.maxBytes)} bytes)`,
    );
  }
  if (inspection.materialCount > options.maxMaterials) {
    errors.push(
      `${label}: material count ${String(inspection.materialCount)} exceeds maxMaterials budget (${String(options.maxMaterials)})`,
    );
  }
  for (const requiredAnim of options.requiredAnimations ?? []) {
    if (!inspection.animationNames.includes(requiredAnim)) {
      errors.push(`${label}: missing required animation "${requiredAnim}"`);
    }
  }
  if (options.requireKtx2) {
    const totalImages = inspection.ktx2TextureCount + inspection.rasterTextureCount;
    if (totalImages > 0 && inspection.rasterTextureCount > 0) {
      errors.push(
        `${label}: found ${String(inspection.rasterTextureCount)} uncompressed raster texture(s) despite KTX2 textureCompression being enabled — run \`yarn assets3d:build\``,
      );
    }
    if (inspection.ktx2TextureCount > 0 && !inspection.usesKhrTextureBasisu) {
      errors.push(
        `${label}: contains KTX2 textures without declaring the KHR_texture_basisu extension`,
      );
    }
  }
  if (
    options.maxTextureDimension !== undefined &&
    inspection.maxTextureDimension > options.maxTextureDimension
  ) {
    errors.push(
      `${label}: max texture dimension ${String(inspection.maxTextureDimension)}px exceeds maxTextureDimension budget (${String(options.maxTextureDimension)}px)`,
    );
  }
  if (
    options.maxVramBytes !== undefined &&
    inspection.estimatedTextureVramBytes > options.maxVramBytes
  ) {
    errors.push(
      `${label}: estimated texture VRAM ${String(inspection.estimatedTextureVramBytes)} bytes exceeds maxVramBytes budget (${String(options.maxVramBytes)} bytes)`,
    );
  }

  return errors;
}
