import { MeshoptDecoder } from "meshoptimizer/decoder";
import { MeshoptEncoder } from "meshoptimizer/encoder";

export const MESHOPT_COMPRESSOR_VERSION = 1;

const MESHOPT_EXTENSION = "EXT_meshopt_compression";

const GLB_MAGIC = 0x46546c67; // "glTF"
const GLB_JSON_CHUNK = 0x4e4f534a; // "JSON"
const GLB_BIN_CHUNK = 0x004e4942; // "BIN\0"

const COMPONENT_UNSIGNED_SHORT = 5123;
const COMPONENT_UNSIGNED_INT = 5125;
const COMPONENT_FLOAT = 5126;
const COMPONENT_BYTES: Readonly<Record<number, number>> = {
  5120: 1,
  5121: 1,
  [COMPONENT_UNSIGNED_SHORT]: 2,
  5122: 2,
  [COMPONENT_UNSIGNED_INT]: 4,
  [COMPONENT_FLOAT]: 4,
};
const TYPE_COMPONENTS: Readonly<Record<string, number>> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

/**
 * Snapping grids. Each step is a power of two, so a snapped value is still an exact float32.
 * Positions are never snapped: models have overlapping parts in the same plane, and moving those by
 * even 0.05 mm changes which one the player sees. Exact positions cost about 2 % of the total size.
 */
const NORMAL_STEP_EXPONENT = -11;
const TEXCOORD_STEP_EXPONENT = -16;
const WEIGHT_STEP_EXPONENT = -16;
const WEIGHT_SUM_TOLERANCE = 1e-3;

const MAX_MANTISSA = 0x7fffff;
/** A compressed buffer view needs about this much extra JSON, so smaller savings are not worth it. */
const MIN_SAVED_BYTES = 200;
type JsonRecord = Record<string, unknown>;

interface MutableAccessor extends JsonRecord {
  bufferView?: number;
  byteOffset?: number;
  componentType?: number;
  count?: number;
  type?: string;
  min?: number[];
  max?: number[];
}

interface MeshoptViewExtension {
  readonly buffer: number;
  readonly byteOffset: number;
  readonly byteLength: number;
  readonly byteStride: number;
  readonly count: number;
  readonly mode: string;
  readonly filter?: string;
}

interface MutableBufferView extends JsonRecord {
  buffer?: number;
  byteOffset?: number;
  byteLength?: number;
  byteStride?: number;
  target?: number;
  extensions?: JsonRecord;
}

interface MutablePrimitive extends JsonRecord {
  readonly attributes?: Readonly<Record<string, number>>;
  readonly indices?: number;
}

interface MutableGltf extends JsonRecord {
  extensionsUsed?: string[];
  extensionsRequired?: string[];
  buffers?: JsonRecord[];
  bufferViews?: MutableBufferView[];
  accessors?: MutableAccessor[];
  readonly images?: { bufferView?: number }[];
  readonly meshes?: { readonly primitives?: readonly MutablePrimitive[] }[];
}

interface GlbParts {
  readonly json: MutableGltf;
  readonly bin: Uint8Array;
}

/** One vertex attribute or index accessor, and how it may be stored. */
interface GeometryStream {
  readonly accessorIndex: number;
  readonly semantic: string;
  /** log2 of the snapping step, or `null` to store the exact input. */
  readonly stepExponent: number | null;
  readonly normalizeWeights: boolean;
}

interface EncodedStream {
  /** Bytes the runtime sees after decoding. */
  readonly raw: Uint8Array;
  readonly stride: number;
  /** Bytes given to the encoder: `raw`, or its exponential-filter form when snapped. */
  readonly encoderInput: Uint8Array;
  readonly filter?: string;
}

export interface GlbMeshoptCompressionResult {
  readonly glbBytes: Uint8Array;
  readonly compressedStreams: number;
  readonly inputGeometryBytes: number;
  readonly outputGeometryBytes: number;
}

function readGlb(bytes: Uint8Array): GlbParts {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.byteLength < 20 || view.getUint32(0, true) !== GLB_MAGIC) {
    throw new Error("Invalid GLB: missing glTF binary magic header");
  }
  const jsonLength = view.getUint32(12, true);
  if (view.getUint32(16, true) !== GLB_JSON_CHUNK) {
    throw new Error("Invalid GLB: first chunk is not JSON");
  }
  const json = JSON.parse(
    new TextDecoder("utf-8").decode(bytes.subarray(20, 20 + jsonLength)),
  ) as MutableGltf;
  const binHeader = 20 + jsonLength;
  if (binHeader + 8 > bytes.byteLength) {
    return { json, bin: new Uint8Array(0) };
  }
  const binLength = view.getUint32(binHeader, true);
  return { json, bin: bytes.subarray(binHeader + 8, binHeader + 8 + binLength) };
}

function align4(length: number): number {
  return Math.ceil(length / 4) * 4;
}

function writeGlb(json: MutableGltf, binParts: readonly Uint8Array[]): Uint8Array {
  const jsonBytes = new TextEncoder().encode(JSON.stringify(json));
  const jsonLength = align4(jsonBytes.byteLength);
  const binLength = binParts.reduce((sum, part) => sum + align4(part.byteLength), 0);
  const total = 12 + 8 + jsonLength + 8 + binLength;
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  view.setUint32(0, GLB_MAGIC, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, total, true);
  view.setUint32(12, jsonLength, true);
  view.setUint32(16, GLB_JSON_CHUNK, true);
  out.fill(0x20, 20, 20 + jsonLength);
  out.set(jsonBytes, 20);
  view.setUint32(20 + jsonLength, binLength, true);
  view.setUint32(24 + jsonLength, GLB_BIN_CHUNK, true);
  let offset = 28 + jsonLength;
  for (const part of binParts) {
    out.set(part, offset);
    offset += align4(part.byteLength);
  }
  return out;
}

function isPresent(accessor: MutableAccessor | undefined): accessor is MutableAccessor {
  return accessor?.bufferView !== undefined && accessor["sparse"] === undefined;
}

function elementLayout(accessor: MutableAccessor): {
  readonly components: number;
  readonly bytes: number;
  readonly count: number;
} {
  const componentBytes = COMPONENT_BYTES[accessor.componentType ?? 0];
  const components = TYPE_COMPONENTS[accessor.type ?? ""];
  if (componentBytes === undefined || components === undefined || accessor.count === undefined) {
    throw new Error("Invalid GLB: unsupported geometry accessor layout");
  }
  return { components, bytes: componentBytes * components, count: accessor.count };
}

/** Copies one accessor's elements out of its (possibly interleaved) view, padded to `stride`. */
function extractElements(
  accessor: MutableAccessor,
  viewBytes: Uint8Array,
  sourceStride: number,
  stride: number,
): Uint8Array {
  const { bytes, count } = elementLayout(accessor);
  const base = accessor.byteOffset ?? 0;
  if (count > 0 && base + (count - 1) * sourceStride + bytes > viewBytes.byteLength) {
    throw new Error("Invalid GLB: geometry accessor exceeds its bufferView");
  }
  const out = new Uint8Array(count * stride);
  for (let i = 0; i < count; i += 1) {
    const from = base + i * sourceStride;
    out.set(viewBytes.subarray(from, from + bytes), i * stride);
  }
  return out;
}

function readView(bin: Uint8Array, view: MutableBufferView): Uint8Array {
  const start = view.byteOffset ?? 0;
  const length = view.byteLength ?? 0;
  if ((view.buffer ?? 0) !== 0 || start + length > bin.byteLength) {
    throw new Error("Invalid GLB: bufferView out of bounds");
  }
  return bin.subarray(start, start + length);
}

function collectGeometryStreams(json: MutableGltf): GeometryStream[] {
  const accessors = json.accessors ?? [];
  const streams = new Map<number, GeometryStream>();
  for (const mesh of json.meshes ?? []) {
    for (const primitive of mesh.primitives ?? []) {
      const attributes = primitive.attributes ?? {};
      const candidates: [string, number][] = Object.entries(attributes);
      if (primitive.indices !== undefined) {
        candidates.push(["INDICES", primitive.indices]);
      }
      for (const [semantic, accessorIndex] of candidates) {
        const accessor = accessors[accessorIndex];
        if (streams.has(accessorIndex) || !isPresent(accessor)) {
          continue;
        }
        // Weights spread over two sets cannot be rebalanced one set at a time: keep them exact.
        const isWeights = semantic === "WEIGHTS_0" && !("WEIGHTS_1" in attributes);
        let stepExponent: number | null = null;
        if (accessor.componentType === COMPONENT_FLOAT) {
          if (semantic === "NORMAL" || semantic === "TANGENT") stepExponent = NORMAL_STEP_EXPONENT;
          else if (semantic.startsWith("TEXCOORD_")) stepExponent = TEXCOORD_STEP_EXPONENT;
          else if (isWeights) stepExponent = WEIGHT_STEP_EXPONENT;
        }
        streams.set(accessorIndex, {
          accessorIndex,
          semantic,
          stepExponent,
          normalizeWeights: isWeights,
        });
      }
    }
  }
  return [...streams.values()];
}

/** Gives rounding error back to the largest weight so weights that summed to 1 still do, exactly. */
function rebalanceWeights(source: Float32Array, mantissas: Int32Array): void {
  const one = 2 ** -WEIGHT_STEP_EXPONENT;
  for (let i = 0; i + 3 < mantissas.length; i += 4) {
    let sourceSum = 0;
    let sum = 0;
    let largest = i;
    for (let j = i; j < i + 4; j += 1) {
      sourceSum += source[j] ?? 0;
      sum += mantissas[j] ?? 0;
      if ((mantissas[j] ?? 0) > (mantissas[largest] ?? 0)) largest = j;
    }
    if (Math.abs(sourceSum - 1) <= WEIGHT_SUM_TOLERANCE) {
      mantissas[largest] = (mantissas[largest] ?? 0) + one - sum;
    }
  }
}

/**
 * Rounds floats to multiples of `2^exponent` and returns both the float32 result and the meshopt
 * EXPONENTIAL-filter payload that decodes to exactly those floats. `null` if a value does not fit.
 */
function snapToGrid(
  source: Float32Array,
  exponent: number,
  normalizeWeights: boolean,
): { readonly values: Float32Array; readonly payload: Int32Array } | null {
  const step = 2 ** exponent;
  const mantissas = new Int32Array(source.length);
  for (let i = 0; i < source.length; i += 1) {
    const mantissa = Math.round((source[i] ?? 0) / step);
    if (!(Math.abs(mantissa) <= MAX_MANTISSA)) {
      return null;
    }
    mantissas[i] = mantissa;
  }
  if (normalizeWeights) {
    rebalanceWeights(source, mantissas);
  }
  return {
    values: Float32Array.from(mantissas, (mantissa) => mantissa * step),
    payload: mantissas.map((mantissa) => (exponent << 24) | (mantissa & 0xffffff)),
  };
}

function asBytes(array: Float32Array | Int32Array): Uint8Array {
  return new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
}

function asFloats(bytes: Uint8Array): Float32Array {
  return new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4);
}

function encodeStream(
  stream: GeometryStream,
  accessor: MutableAccessor,
  view: MutableBufferView,
  bin: Uint8Array,
): EncodedStream {
  const { bytes } = elementLayout(accessor);
  const isIndex = stream.semantic === "INDICES";
  const stride = isIndex ? bytes : align4(bytes);
  const exact = extractElements(accessor, readView(bin, view), view.byteStride ?? bytes, stride);
  const snapped =
    stream.stepExponent === null
      ? null
      : snapToGrid(asFloats(exact), stream.stepExponent, stream.normalizeWeights);
  if (!snapped) {
    return { raw: exact, stride, encoderInput: exact };
  }
  return {
    raw: asBytes(snapped.values),
    stride,
    encoderInput: asBytes(snapped.payload),
    filter: "EXPONENTIAL",
  };
}

function listReferencedViews(value: unknown, into: Set<number>): void {
  if (Array.isArray(value)) {
    for (const item of value) listReferencedViews(item, into);
  } else if (typeof value === "object" && value !== null) {
    for (const [key, child] of Object.entries(value)) {
      if (key === "bufferView" && typeof child === "number") into.add(child);
      else listReferencedViews(child, into);
    }
  }
}

function remapReferencedViews(value: unknown, remap: ReadonlyMap<number, number>): void {
  if (Array.isArray(value)) {
    for (const item of value) remapReferencedViews(item, remap);
  } else if (typeof value === "object" && value !== null) {
    const record = value as JsonRecord;
    for (const [key, child] of Object.entries(record)) {
      if (key === "bufferView" && typeof child === "number") {
        record[key] = remap.get(child) ?? child;
      } else {
        remapReferencedViews(child, remap);
      }
    }
  }
}

/** True when the GLB already stores compressed geometry. */
export function hasMeshoptGeometry(glbBytes: Uint8Array): boolean {
  return readGlb(glbBytes).json.extensionsUsed?.includes(MESHOPT_EXTENSION) ?? false;
}

/**
 * Compresses vertex and index data with `EXT_meshopt_compression`.
 *
 * Unlike gltf-transform's `meshopt()` preset this never changes what the games see structurally:
 * attributes still decode to float32, vertices and triangles keep their order, and node transforms
 * are untouched, so `getVerticesData`, `MergeMeshes`, sub-mesh animation, and instancing all behave
 * as they did with uncompressed models. Textures, animation, and skin data are copied verbatim.
 */
export async function compressGlbGeometry(
  glbBytes: Uint8Array,
): Promise<GlbMeshoptCompressionResult> {
  await MeshoptEncoder.ready;
  const { json, bin } = readGlb(glbBytes);
  const streams = collectGeometryStreams(json);
  if (streams.length === 0 || json.extensionsUsed?.includes(MESHOPT_EXTENSION)) {
    return { glbBytes, compressedStreams: 0, inputGeometryBytes: 0, outputGeometryBytes: 0 };
  }

  const oldViews = json.bufferViews ?? [];
  const accessors = json.accessors ?? [];
  const newViews: MutableBufferView[] = [];
  const binParts: Uint8Array[] = [];
  let binLength = 0;
  const appendBin = (part: Uint8Array): number => {
    const offset = binLength;
    binParts.push(part);
    binLength += align4(part.byteLength);
    return offset;
  };

  const rewritten: { readonly accessor: MutableAccessor; readonly viewIndex: number }[] = [];
  let fallbackLength = 0;
  let compressedStreams = 0;
  let inputGeometryBytes = 0;
  let outputGeometryBytes = 0;

  for (const stream of streams) {
    const accessor = accessors[stream.accessorIndex];
    const oldView = oldViews[accessor?.bufferView ?? -1];
    if (!accessor || !oldView) {
      throw new Error("Invalid GLB: geometry accessor references a missing bufferView");
    }
    const encoded = encodeStream(stream, accessor, oldView, bin);
    const isIndex = stream.semantic === "INDICES";
    const mode = isIndex ? "INDICES" : "ATTRIBUTES";
    const { stride, raw } = encoded;
    const count = raw.byteLength / stride;
    const compressed =
      isIndex && stride === 1
        ? null
        : MeshoptEncoder.encodeGltfBuffer(encoded.encoderInput, count, stride, mode);

    const shared: MutableBufferView = {
      byteLength: raw.byteLength,
      ...(isIndex ? {} : { byteStride: stride }),
      ...(oldView.target !== undefined ? { target: oldView.target } : {}),
    };
    inputGeometryBytes += raw.byteLength;
    if (compressed && compressed.byteLength + MIN_SAVED_BYTES < raw.byteLength) {
      const extension: MeshoptViewExtension = {
        buffer: 0,
        byteOffset: appendBin(compressed),
        byteLength: compressed.byteLength,
        byteStride: stride,
        count,
        mode,
        ...(encoded.filter !== undefined ? { filter: encoded.filter } : {}),
      };
      newViews.push({
        buffer: 1,
        byteOffset: fallbackLength,
        ...shared,
        extensions: { [MESHOPT_EXTENSION]: extension },
      });
      fallbackLength += align4(raw.byteLength);
      compressedStreams += 1;
      outputGeometryBytes += compressed.byteLength;
    } else {
      newViews.push({ buffer: 0, byteOffset: appendBin(raw), ...shared });
      outputGeometryBytes += raw.byteLength;
    }

    rewritten.push({ accessor, viewIndex: newViews.length - 1 });
    delete accessor.bufferView;
    delete accessor.byteOffset;
    if (encoded.filter !== undefined) {
      // Optional on everything but positions, and the snapped values may lie just outside them.
      delete accessor.min;
      delete accessor.max;
    }
  }

  // Everything still pointing at an old view (images, animation, skins) keeps its exact bytes.
  const referenced = new Set<number>();
  listReferencedViews(json, referenced);
  const remap = new Map<number, number>();
  for (const oldIndex of [...referenced].sort((a, b) => a - b)) {
    const oldView = oldViews[oldIndex];
    if (!oldView) {
      throw new Error(`Invalid GLB: missing bufferView ${String(oldIndex)}`);
    }
    remap.set(oldIndex, newViews.length);
    newViews.push({ ...oldView, byteOffset: appendBin(readView(bin, oldView)) });
  }
  delete json.bufferViews;
  remapReferencedViews(json, remap);
  for (const { accessor, viewIndex } of rewritten) {
    accessor.bufferView = viewIndex;
  }

  json.bufferViews = newViews;
  json.buffers = [{ byteLength: binLength }];
  if (compressedStreams > 0) {
    json.buffers.push({
      byteLength: fallbackLength,
      extensions: { [MESHOPT_EXTENSION]: { fallback: true } },
    });
    json.extensionsUsed = [...(json.extensionsUsed ?? []), MESHOPT_EXTENSION];
    json.extensionsRequired = [...(json.extensionsRequired ?? []), MESHOPT_EXTENSION];
  }

  return {
    glbBytes: writeGlb(json, binParts),
    compressedStreams,
    inputGeometryBytes,
    outputGeometryBytes,
  };
}

function decodeView(json: MutableGltf, bin: Uint8Array, view: MutableBufferView): Uint8Array {
  const extension = view.extensions?.[MESHOPT_EXTENSION] as MeshoptViewExtension | undefined;
  if (!extension) {
    return readView(bin, view);
  }
  if (!json.extensionsRequired?.includes(MESHOPT_EXTENSION)) {
    throw new Error(`Invalid GLB: ${MESHOPT_EXTENSION} is used but not required`);
  }
  if (extension.count * extension.byteStride !== view.byteLength) {
    throw new Error("Invalid GLB: compressed bufferView size does not match its element count");
  }
  const target = new Uint8Array(extension.count * extension.byteStride);
  MeshoptDecoder.decodeGltfBuffer(
    target,
    extension.count,
    extension.byteStride,
    readView(bin, extension as unknown as MutableBufferView),
    extension.mode,
    extension.filter,
  );
  return target;
}

/**
 * Decodes every vertex and index stream the way the game will and reports what does not hold:
 * unreadable data, indices past the last vertex, positions outside the declared bounds, or (with
 * `requireCompression`) geometry the build step should have compressed but did not. Pure Node, no Blender.
 */
export async function auditGlbGeometry(
  glbBytes: Uint8Array,
  options: { readonly label: string; readonly requireCompression: boolean },
): Promise<readonly string[]> {
  await MeshoptDecoder.ready;
  const { label, requireCompression } = options;
  const errors: string[] = [];
  try {
    // Ask the compressor itself: it leaves alone what would not get smaller.
    if (requireCompression && (await compressGlbGeometry(glbBytes)).compressedStreams > 0) {
      throw new Error(
        "found uncompressed geometry despite geometryCompression being enabled — run `yarn assets3d:build`",
      );
    }
    const { json, bin } = readGlb(glbBytes);
    const accessors = json.accessors ?? [];
    const decodedViews = new Map<number, Uint8Array>();
    const readAccessor = (index: number): DataView | null => {
      const accessor = accessors[index];
      if (!isPresent(accessor)) return null;
      const viewIndex = accessor.bufferView ?? -1;
      const view = json.bufferViews?.[viewIndex];
      if (!view) throw new Error(`Invalid GLB: missing bufferView ${String(viewIndex)}`);
      let bytes = decodedViews.get(viewIndex);
      if (!bytes) {
        bytes = decodeView(json, bin, view);
        decodedViews.set(viewIndex, bytes);
      }
      const { bytes: elementBytes } = elementLayout(accessor);
      const tight = extractElements(accessor, bytes, view.byteStride ?? elementBytes, elementBytes);
      return new DataView(tight.buffer);
    };

    for (const mesh of json.meshes ?? []) {
      for (const primitive of mesh.primitives ?? []) {
        for (const index of Object.values(primitive.attributes ?? {})) readAccessor(index);

        const positionIndex = primitive.attributes?.["POSITION"] ?? -1;
        const position = accessors[positionIndex];
        const positions = readAccessor(positionIndex);
        if (position?.componentType === COMPONENT_FLOAT && positions) {
          for (let i = 0; i * 4 < positions.byteLength; i += 1) {
            const value = positions.getFloat32(i * 4, true);
            const min = position.min?.[i % 3] ?? Number.NEGATIVE_INFINITY;
            const max = position.max?.[i % 3] ?? Number.POSITIVE_INFINITY;
            // Exporters write bounds in decimal, so allow for the last printed digit.
            const slack = 1e-5 * Math.max(1, Math.abs(min), Math.abs(max));
            if (!(value >= min - slack && value <= max + slack)) {
              throw new Error(
                `vertex position ${String(value)} is outside its declared bounds [${String(min)}, ${String(max)}]`,
              );
            }
          }
        }

        const indices = primitive.indices === undefined ? null : readAccessor(primitive.indices);
        const componentType = accessors[primitive.indices ?? -1]?.componentType ?? 0;
        const size = COMPONENT_BYTES[componentType] ?? 1;
        const vertexCount = position?.count ?? 0;
        for (let offset = 0; indices && offset < indices.byteLength; offset += size) {
          const index =
            size === 4
              ? indices.getUint32(offset, true)
              : size === 2
                ? indices.getUint16(offset, true)
                : indices.getUint8(offset);
          if (index >= vertexCount) {
            throw new Error(
              `index ${String(index)} is past the last vertex (${String(vertexCount)} vertices)`,
            );
          }
        }
      }
    }
  } catch (err) {
    errors.push(`${label}: ${err instanceof Error ? err.message : String(err)}`);
  }
  return errors;
}
