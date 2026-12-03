import { Canvas } from "excalibur";
import { traceRoundedRect } from "../../../shared/ui.ts";
import { getPerkDefinition, type EncorePerkId } from "../state/perks.ts";

const ICON_BG = "rgba(15, 23, 42, 0.92)";
const perkIconCache = new Map<string, Canvas>();

function drawPerkGlyph(
  ctx: CanvasRenderingContext2D,
  perkId: EncorePerkId,
  accentHex: string,
  size: number,
): void {
  const s = size / 28; // normalized scale relative to 28x28 coordinate space
  const cx = size / 2;
  const cy = size / 2;

  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  switch (perkId) {
    case "cluster_grenades": {
      // Three clustered mini-bombs in a triangle with bright sparks
      const orbs: readonly { readonly x: number; readonly y: number }[] = [
        { x: cx, y: cy - 4.4 * s },
        { x: cx - 4.8 * s, y: cy + 3.8 * s },
        { x: cx + 4.8 * s, y: cy + 3.8 * s },
      ];
      for (const orb of orbs) {
        ctx.fillStyle = accentHex;
        ctx.beginPath();
        ctx.arc(orb.x, orb.y, 3.6 * s, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#fef08a";
        ctx.beginPath();
        ctx.arc(orb.x - 1.1 * s, orb.y - 1.2 * s, 1.15 * s, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }

    case "ricochet_rounds": {
      // Vertical wall bar on the right + sharp deflecting trajectory arrow
      ctx.strokeStyle = "#cbd5e1";
      ctx.lineWidth = 2.2 * s;
      ctx.beginPath();
      ctx.moveTo(cx + 6.8 * s, cy - 7.5 * s);
      ctx.lineTo(cx + 6.8 * s, cy + 7.5 * s);
      ctx.stroke();

      ctx.strokeStyle = accentHex;
      ctx.lineWidth = 2.4 * s;
      ctx.beginPath();
      ctx.moveTo(cx - 7.5 * s, cy + 5.5 * s);
      ctx.lineTo(cx + 4.6 * s, cy - 0.5 * s);
      ctx.lineTo(cx - 5.0 * s, cy - 6.0 * s);
      ctx.stroke();

      // Arrowhead at top-left
      ctx.fillStyle = accentHex;
      ctx.beginPath();
      ctx.moveTo(cx - 7.6 * s, cy - 7.4 * s);
      ctx.lineTo(cx - 1.8 * s, cy - 7.2 * s);
      ctx.lineTo(cx - 4.6 * s, cy - 2.3 * s);
      ctx.closePath();
      ctx.fill();
      break;
    }

    case "vampiric_riff": {
      // Bold crimson heart with a crisp white "+" healing cross inside
      ctx.fillStyle = accentHex;
      ctx.beginPath();
      ctx.moveTo(cx, cy + 7.4 * s);
      ctx.bezierCurveTo(cx - 10.5 * s, cy + 1.5 * s, cx - 9.5 * s, cy - 7.8 * s, cx, cy - 3.0 * s);
      ctx.bezierCurveTo(cx + 9.5 * s, cy - 7.8 * s, cx + 10.5 * s, cy + 1.5 * s, cx, cy + 7.4 * s);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2.0 * s;
      ctx.beginPath();
      ctx.moveTo(cx, cy - 2.2 * s);
      ctx.lineTo(cx, cy + 3.4 * s);
      ctx.moveTo(cx - 2.8 * s, cy + 0.6 * s);
      ctx.lineTo(cx + 2.8 * s, cy + 0.6 * s);
      ctx.stroke();
      break;
    }

    case "shockwave_dash": {
      // Fast double forward chevrons (>>) representing Stage-Dive Dash Slam
      ctx.strokeStyle = accentHex;
      ctx.lineWidth = 2.7 * s;
      for (const offset of [-3.4 * s, 2.8 * s]) {
        ctx.beginPath();
        ctx.moveTo(cx + offset - 3.6 * s, cy - 6.0 * s);
        ctx.lineTo(cx + offset + 2.8 * s, cy);
        ctx.lineTo(cx + offset - 3.6 * s, cy + 6.0 * s);
        ctx.stroke();
      }
      break;
    }

    case "overclocked_mag": {
      // Three upright ammo cartridges side-by-side (Extended Mag)
      const xs = [-5.0 * s, 0, 5.0 * s];
      for (const dx of xs) {
        const bx = cx + dx;
        ctx.fillStyle = accentHex;
        traceRoundedRect(ctx, bx - 1.7 * s, cy - 3.0 * s, 3.4 * s, 9.2 * s, 1.0 * s);
        ctx.fill();
        // Bullet tip
        ctx.fillStyle = "#e0f2fe";
        ctx.beginPath();
        ctx.moveTo(bx - 1.7 * s, cy - 3.0 * s);
        ctx.quadraticCurveTo(bx, cy - 8.2 * s, bx + 1.7 * s, cy - 3.0 * s);
        ctx.closePath();
        ctx.fill();
      }
      break;
    }

    case "mega_blast": {
      // Bold 8-point starburst explosion (Mega Pyro)
      ctx.fillStyle = accentHex;
      ctx.beginPath();
      const spikes = 8;
      for (let i = 0; i < spikes * 2; i += 1) {
        const angle = (i * Math.PI) / spikes - Math.PI / 2;
        const radius = i % 2 === 0 ? 8.6 * s : 3.9 * s;
        const px = cx + Math.cos(angle) * radius;
        const py = cy + Math.sin(angle) * radius;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = "#fef9c3";
      ctx.beginPath();
      ctx.arc(cx, cy, 2.6 * s, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case "amp_surge": {
      // High-voltage lightning bolt (Amp Surge)
      ctx.fillStyle = accentHex;
      ctx.beginPath();
      ctx.moveTo(cx + 1.6 * s, cy - 8.2 * s);
      ctx.lineTo(cx - 5.4 * s, cy + 0.8 * s);
      ctx.lineTo(cx - 0.6 * s, cy + 0.8 * s);
      ctx.lineTo(cx - 2.2 * s, cy + 8.4 * s);
      ctx.lineTo(cx + 5.6 * s, cy - 1.2 * s);
      ctx.lineTo(cx + 0.7 * s, cy - 1.2 * s);
      ctx.closePath();
      ctx.fill();
      break;
    }

    case "heavy_metal_jacket": {
      // Armored shield emblem with bright inner highlight (Metal Jacket)
      ctx.fillStyle = accentHex;
      ctx.beginPath();
      ctx.moveTo(cx, cy - 8.0 * s);
      ctx.lineTo(cx + 6.8 * s, cy - 5.0 * s);
      ctx.lineTo(cx + 6.0 * s, cy + 1.4 * s);
      ctx.quadraticCurveTo(cx + 4.4 * s, cy + 6.2 * s, cx, cy + 8.4 * s);
      ctx.quadraticCurveTo(cx - 4.4 * s, cy + 6.2 * s, cx - 6.0 * s, cy + 1.4 * s);
      ctx.lineTo(cx - 6.8 * s, cy - 5.0 * s);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = "#ecfdf5";
      ctx.lineWidth = 1.9 * s;
      ctx.beginPath();
      ctx.moveTo(cx, cy - 3.6 * s);
      ctx.lineTo(cx, cy + 3.4 * s);
      ctx.moveTo(cx - 3.2 * s, cy - 0.2 * s);
      ctx.lineTo(cx + 3.2 * s, cy - 0.2 * s);
      ctx.stroke();
      break;
    }

    case "steady_hands": {
      // Stabilized precision reticle (ring + 4 inward crosshair ticks + center pip)
      ctx.strokeStyle = accentHex;
      ctx.lineWidth = 2.0 * s;
      ctx.beginPath();
      ctx.arc(cx, cy, 6.2 * s, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = "#ccfbf1";
      ctx.lineWidth = 1.9 * s;
      ctx.beginPath();
      ctx.moveTo(cx, cy - 8.6 * s);
      ctx.lineTo(cx, cy - 3.8 * s);
      ctx.moveTo(cx, cy + 3.8 * s);
      ctx.lineTo(cx, cy + 8.6 * s);
      ctx.moveTo(cx - 8.6 * s, cy);
      ctx.lineTo(cx - 3.8 * s, cy);
      ctx.moveTo(cx + 3.8 * s, cy);
      ctx.lineTo(cx + 8.6 * s, cy);
      ctx.stroke();

      ctx.fillStyle = accentHex;
      ctx.beginPath();
      ctx.arc(cx, cy, 1.9 * s, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
  }

  ctx.restore();
}

export function getPerkIconGraphic(perkId: EncorePerkId, size = 28): Canvas {
  const key = `${perkId}:${String(size)}`;
  const cached = perkIconCache.get(key);
  if (cached) {
    return cached;
  }

  const def = getPerkDefinition(perkId);
  const graphic = new Canvas({
    width: size,
    height: size,
    cache: true,
    draw: (ctx: CanvasRenderingContext2D) => {
      const pad = 1.5;
      const boxSize = size - pad * 2;
      const radius = Math.max(4, size * 0.22);

      traceRoundedRect(ctx, pad, pad, boxSize, boxSize, radius);
      ctx.fillStyle = ICON_BG;
      ctx.fill();
      ctx.lineWidth = Math.max(1.6, size * 0.065);
      ctx.strokeStyle = def.accentHex;
      ctx.stroke();

      drawPerkGlyph(ctx, perkId, def.accentHex, size);
    },
  });

  perkIconCache.set(key, graphic);
  return graphic;
}
