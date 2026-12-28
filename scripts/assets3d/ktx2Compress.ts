import { Document, NodeIO, type Texture } from "@gltf-transform/core";
import { ALL_EXTENSIONS, KHRTextureBasisu } from "@gltf-transform/extensions";
import { encodeToKTX2 } from "ktx2-encoder";
import sharp from "sharp";
import { parseGlbMetadata } from "./glbInspect.ts";
import type { TextureCompressionMode } from "./manifest.ts";

export const KTX2_COMPRESSOR_VERSION = 1;

export type ActiveTextureCompressionMode = Exclude<TextureCompressionMode, "none">;

export type TextureSlotUsage = "normal" | "linear-data" | "srgb-color";

export interface GlbKtx2CompressionResult {
  readonly glbBytes: Uint8Array;
  readonly compressedTextures: number;
  readonly skippedTextures: number;
  readonly inputTextureBytes: number;
  readonly outputTextureBytes: number;
}

const SUPPORTED_RASTER_MIME_TYPES: ReadonlySet<string> = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
]);

const LINEAR_DATA_SLOTS: ReadonlySet<string> = new Set([
  "metallicRoughnessTexture",
  "occlusionTexture",
  "clearcoatRoughnessTexture",
  "clearcoatNormalTexture",
  "sheenRoughnessTexture",
  "specularTexture",
  "thicknessTexture",
  "anisotropyTexture",
  "iridescenceTexture",
  "iridescenceThicknessTexture",
]);

function roundUpMultipleOf4(size: number): number {
  const safe = Math.max(4, Math.round(size));
  return Math.ceil(safe / 4) * 4;
}

function listTextureSlots(texture: Texture): readonly string[] {
  const document = Document.fromGraph(texture.getGraph());
  const root = document?.getRoot() ?? null;
  const slots = new Set<string>();
  for (const edge of texture.getGraph().listParentEdges(texture)) {
    if (edge.getParent() !== root) {
      slots.add(edge.getName());
    }
  }
  return [...slots].sort();
}

/**
 * Classifies how a glTF texture is sampled by materials so KTX2 encoding picks
 * the right color space (sRGB vs linear) and codec preset (UASTC vs ETC1S).
 */
export function classifyTextureSlots(slots: readonly string[]): TextureSlotUsage {
  if (slots.some((slot) => slot === "normalTexture" || slot === "clearcoatNormalTexture")) {
    return "normal";
  }
  if (slots.some((slot) => LINEAR_DATA_SLOTS.has(slot))) {
    return "linear-data";
  }
  return "srgb-color";
}

async function decodeRasterToMultipleOf4Rgba(
  imageBytes: Uint8Array,
): Promise<{ readonly width: number; readonly height: number; readonly data: Uint8Array }> {
  const pipeline = sharp(imageBytes).ensureAlpha();
  const metadata = await pipeline.metadata();
  const rawWidth = metadata.width;
  const rawHeight = metadata.height;
  const targetWidth = roundUpMultipleOf4(rawWidth);
  const targetHeight = roundUpMultipleOf4(rawHeight);

  const resized =
    targetWidth !== rawWidth || targetHeight !== rawHeight
      ? pipeline.resize(targetWidth, targetHeight, { fit: "fill", kernel: "lanczos3" })
      : pipeline;

  const { data, info } = await resized.raw().toBuffer({ resolveWithObject: true });
  return {
    width: info.width,
    height: info.height,
    data: new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
  };
}

/**
 * Compresses embedded PNG/JPEG/WebP textures inside a GLB to KTX2 / Basis Universal
 * (`KHR_texture_basisu`) with slot-aware sRGB/linear & normal-map presets so Xbox Series X|S
 * (WebView2 ANGLE D3D11 BC7/BC1) and Apple Metal (ASTC/BC7) keep textures block-compressed
 * directly in GPU VRAM.
 */
export async function compressGlbTexturesToKtx2(
  glbBytes: Uint8Array,
  mode: ActiveTextureCompressionMode,
): Promise<GlbKtx2CompressionResult> {
  const precheck = parseGlbMetadata(glbBytes);
  if (precheck.rasterTextureCount === 0) {
    return {
      glbBytes,
      compressedTextures: 0,
      skippedTextures: precheck.ktx2TextureCount,
      inputTextureBytes: 0,
      outputTextureBytes: 0,
    };
  }

  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
  const document = await io.readBinary(glbBytes);
  const textures = document.getRoot().listTextures();

  let compressedTextures = 0;
  let skippedTextures = 0;
  let inputTextureBytes = 0;
  let outputTextureBytes = 0;

  for (const texture of textures) {
    const mimeType = texture.getMimeType();
    if (!SUPPORTED_RASTER_MIME_TYPES.has(mimeType)) {
      skippedTextures += 1;
      continue;
    }

    const imageBytes = texture.getImage();
    if (!imageBytes || imageBytes.byteLength === 0) {
      skippedTextures += 1;
      continue;
    }

    const slots = listTextureSlots(texture);
    const usage = classifyTextureSlots(slots);
    const useEtc1s = mode === "etc1s" && usage === "srgb-color";
    const isSrgb = usage === "srgb-color";

    const encoded = await encodeToKTX2(imageBytes, {
      isKTX2File: true,
      generateMipmap: true,
      isYFlip: false,
      isPerceptual: isSrgb,
      isSetKTX2SRGBTransferFunc: isSrgb,
      isNormalMap: usage === "normal",
      isUASTC: !useEtc1s,
      needSupercompression: !useEtc1s,
      uastcLDRQualityLevel: 2,
      enableRDO: mode === "auto" && usage === "srgb-color",
      rdoQualityLevel: 1.0,
      qualityLevel: useEtc1s ? 192 : undefined,
      compressionLevel: useEtc1s ? 2 : undefined,
      imageDecoder: decodeRasterToMultipleOf4Rgba,
    });

    inputTextureBytes += imageBytes.byteLength;
    outputTextureBytes += encoded.byteLength;
    texture.setImage(encoded);
    texture.setMimeType("image/ktx2");
    compressedTextures += 1;
  }

  if (compressedTextures === 0) {
    return {
      glbBytes,
      compressedTextures: 0,
      skippedTextures,
      inputTextureBytes: 0,
      outputTextureBytes: 0,
    };
  }

  document.createExtension(KHRTextureBasisu).setRequired(true);
  const outputGlb = await io.writeBinary(document);
  return {
    glbBytes: outputGlb,
    compressedTextures,
    skippedTextures,
    inputTextureBytes,
    outputTextureBytes,
  };
}
