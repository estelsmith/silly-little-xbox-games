import sharp, { type OverlayOptions } from "sharp";
import type { GlbInspection } from "./glbInspect.ts";

export interface TurntableViewInput {
  readonly label: string;
  readonly pngBuffer: Buffer;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export async function composeModelContactSheet(
  modelId: string,
  views: readonly TurntableViewInput[],
  inspection: GlbInspection,
): Promise<Buffer> {
  const cellSize = 512;
  const gutter = 16;
  const headerHeight = 68;
  const cols = 2;
  const rows = Math.max(1, Math.ceil(views.length / cols));

  const totalWidth = gutter + cols * (cellSize + gutter);
  const totalHeight = headerHeight + gutter + rows * (cellSize + gutter);

  const kb = (inspection.byteLength / 1024).toFixed(1);
  const dims = `${inspection.bounds.width.toFixed(2)}m x ${inspection.bounds.height.toFixed(2)}m x ${inspection.bounds.depth.toFixed(2)}m`;
  const ktx2Tag =
    inspection.ktx2TextureCount > 0 ? `  |  ${String(inspection.ktx2TextureCount)} KTX2` : "";
  const statsLine = `${String(inspection.triangleCount)} tris  |  ${String(inspection.vertexCount)} verts  |  ${String(inspection.materialCount)} mats${ktx2Tag}  |  ${dims}  |  ${kb} KB`;

  const labelSvgs: string[] = [];
  const composites: OverlayOptions[] = [];

  for (let i = 0; i < views.length; i += 1) {
    const view = views[i];
    if (!view) continue;
    const col = i % cols;
    const row = Math.floor(i / cols);
    const left = gutter + col * (cellSize + gutter);
    const top = headerHeight + gutter + row * (cellSize + gutter);

    const resized = await sharp(view.pngBuffer)
      .resize(cellSize, cellSize, { fit: "cover", kernel: "lanczos3" })
      .png()
      .toBuffer();

    composites.push({ input: resized, left, top });

    labelSvgs.push(`
      <rect x="${String(left)}" y="${String(top)}" width="${String(cellSize)}" height="${String(cellSize)}"
            fill="none" stroke="#334155" stroke-width="2" />
      <rect x="${String(left + 12)}" y="${String(top + 12)}" width="${String(Math.max(112, view.label.length * 10 + 24))}" height="28"
            rx="6" fill="rgba(15, 23, 42, 0.84)" stroke="#475569" stroke-width="1" />
      <text x="${String(left + 24)}" y="${String(top + 31)}"
            font-family="system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
            font-size="13" font-weight="700" letter-spacing="0.8" fill="#f8fafc">${escapeXml(view.label)}</text>
    `);
  }

  const overlaySvg = Buffer.from(`
    <svg xmlns="http://www.w3.org/2000/svg" width="${String(totalWidth)}" height="${String(totalHeight)}">
      <rect x="0" y="0" width="${String(totalWidth)}" height="${String(headerHeight)}" fill="#0f172a" />
      <line x1="0" y1="${String(headerHeight - 1)}" x2="${String(totalWidth)}" y2="${String(headerHeight - 1)}" stroke="#334155" stroke-width="2" />
      <text x="${String(gutter)}" y="30"
            font-family="system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
            font-size="22" font-weight="800" fill="#f8fafc">${escapeXml(modelId)}</text>
      <text x="${String(gutter)}" y="53"
            font-family="ui-monospace, SFMono-Regular, Menlo, monospace"
            font-size="13" fill="#94a3b8">${escapeXml(statsLine)}</text>
      ${labelSvgs.join("\n")}
    </svg>
  `);

  composites.push({ input: overlaySvg, left: 0, top: 0 });

  return sharp({
    create: {
      width: totalWidth,
      height: totalHeight,
      channels: 4,
      background: { r: 15, g: 23, b: 42, alpha: 1 },
    },
  })
    .composite(composites)
    .png({ compressionLevel: 9 })
    .toBuffer();
}
