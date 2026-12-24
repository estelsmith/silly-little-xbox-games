import type { Canvas } from "excalibur";
import { createCrispCanvas, traceRoundedRect } from "../../../shared/ui.ts";
import type { TurtleDiveState } from "../components/laneObjectComponent.ts";
import type { VehicleKind } from "../config.ts";

const frogCache = new Map<string, Canvas>();
const vehicleCache = new Map<string, Canvas>();
const logCache = new Map<string, Canvas>();
const turtleCache = new Map<string, Canvas>();
const crocCache = new Map<string, Canvas>();
const snakeCache = new Map<string, Canvas>();
let ladyFrogGraphicCache: Canvas | null = null;

/**
 * Releases level-scaled log and crocodile bitmaps when rebuilding lanes for a
 * new level so obsolete widths do not accumulate across multi-level runs.
 */
export function clearLevelScaledGraphicsCache(): void {
  logCache.clear();
  crocCache.clear();
}

/**
 * Releases cached offscreen Canvas bitmaps when leaving Hopper's Crossing so
 * Excalibur's texture GC can reclaim GPU memory between games.
 */
export function clearCrossingGraphicsCache(): void {
  frogCache.clear();
  vehicleCache.clear();
  clearLevelScaledGraphicsCache();
  turtleCache.clear();
  snakeCache.clear();
  ladyFrogGraphicCache = null;
}

function drawFrogBody(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  scale: number,
  leaping: boolean,
  bodyColor: string,
  stripeColor: string,
  legColor: string,
  eyeColor: string,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);

  // Drop shadow underneath frog
  ctx.fillStyle = "rgba(5, 10, 20, 0.34)";
  ctx.beginPath();
  ctx.ellipse(0, leaping ? 6 : 3, 15, leaping ? 11 : 13, 0, 0, Math.PI * 2);
  ctx.fill();

  // Hind legs (tucked when idle, stretched back when leaping)
  ctx.fillStyle = legColor;
  ctx.strokeStyle = "#082f1b";
  ctx.lineWidth = 1.6;
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.scale(side, 1);
    if (leaping) {
      // Stretched jumping legs
      ctx.beginPath();
      ctx.ellipse(10, 12, 4.5, 9, -0.35, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Webbed back foot
      ctx.beginPath();
      ctx.moveTo(10, 19);
      ctx.lineTo(17, 22);
      ctx.lineTo(13, 24);
      ctx.lineTo(8, 22);
      ctx.closePath();
      ctx.fill();
    } else {
      // Tucked thighs
      ctx.beginPath();
      ctx.ellipse(12, 6, 5.5, 8.5, 0.45, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Tucked feet
      ctx.beginPath();
      ctx.ellipse(15, 13, 4.5, 2.8, 0.2, 0, Math.PI * 2);
      ctx.fill();
    }
    // Front arms
    ctx.beginPath();
    if (leaping) {
      ctx.ellipse(11, -11, 3.6, 7.2, 0.4, 0, Math.PI * 2);
    } else {
      ctx.ellipse(12, -6, 3.8, 5.8, 0.55, 0, Math.PI * 2);
    }
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // Main oval torso
  ctx.fillStyle = bodyColor;
  ctx.strokeStyle = "#082f1b";
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.ellipse(0, leaping ? -1 : 1, leaping ? 10.5 : 12, leaping ? 14 : 13, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Bright lime dorsal highlight stripe & spots
  ctx.fillStyle = stripeColor;
  ctx.beginPath();
  ctx.ellipse(0, leaping ? -2 : 0, 4.2, leaping ? 9.5 : 8.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(-6, 3, 2.1, 0, Math.PI * 2);
  ctx.arc(6, 3, 2.1, 0, Math.PI * 2);
  ctx.fill();

  // Expressive bulging eyes near top of head
  for (const side of [-1, 1]) {
    const ex = side * 6.5;
    const ey = leaping ? -11 : -8.5;
    ctx.fillStyle = bodyColor;
    ctx.beginPath();
    ctx.arc(ex, ey, 4.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = eyeColor;
    ctx.beginPath();
    ctx.arc(ex, ey - 0.6, 3.1, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#090d16";
    ctx.beginPath();
    ctx.arc(ex, ey - 1.3, 1.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(ex - 0.9, ey - 2.0, 0.7, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

export function getFrogGraphic(leaping: boolean, carryingLadyFrog: boolean): Canvas {
  const key = `${leaping ? "hop" : "idle"}:${carryingLadyFrog ? "lady" : "solo"}`;
  const existing = frogCache.get(key);
  if (existing) {
    return existing;
  }

  const size = 56;
  const graphic = createCrispCanvas({
    width: size,
    height: size,
    cache: true,
    draw: (ctx: CanvasRenderingContext2D) => {
      drawFrogBody(
        ctx,
        size / 2,
        size / 2,
        1.0,
        leaping,
        "#22c55e",
        "#a3e635",
        "#16a34a",
        "#fef08a",
      );

      if (carryingLadyFrog) {
        // Cute piggyback Lady Frog riding on the player's back
        drawFrogBody(
          ctx,
          size / 2,
          size / 2 + 4,
          0.56,
          false,
          "#ec4899",
          "#fbcfe8",
          "#db2777",
          "#fef9c3",
        );
        // Tiny golden bow on Lady Frog's head
        ctx.fillStyle = "#fde047";
        ctx.beginPath();
        ctx.arc(size / 2 - 3, size / 2 - 2, 2.3, 0, Math.PI * 2);
        ctx.arc(size / 2 + 3, size / 2 - 2, 2.3, 0, Math.PI * 2);
        ctx.fill();
      }
    },
  });

  frogCache.set(key, graphic);
  return graphic;
}

export function getLadyFrogGraphic(): Canvas {
  if (ladyFrogGraphicCache) {
    return ladyFrogGraphicCache;
  }
  const size = 48;
  ladyFrogGraphicCache = createCrispCanvas({
    width: size,
    height: size,
    cache: true,
    draw: (ctx: CanvasRenderingContext2D) => {
      // Soft pink sparkle halo so the bonus frog stands out from 10 feet away
      ctx.fillStyle = "rgba(244, 114, 182, 0.28)";
      ctx.beginPath();
      ctx.arc(size / 2, size / 2, 20, 0, Math.PI * 2);
      ctx.fill();

      drawFrogBody(
        ctx,
        size / 2,
        size / 2 + 1,
        0.88,
        false,
        "#ec4899",
        "#fbcfe8",
        "#db2777",
        "#fef9c3",
      );

      // Golden ribbon bow on top of head
      ctx.fillStyle = "#fde047";
      ctx.strokeStyle = "#854d0e";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(size / 2, size / 2 - 11);
      ctx.lineTo(size / 2 - 6, size / 2 - 15);
      ctx.lineTo(size / 2 - 5, size / 2 - 8);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(size / 2, size / 2 - 11);
      ctx.lineTo(size / 2 + 6, size / 2 - 15);
      ctx.lineTo(size / 2 + 5, size / 2 - 8);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(size / 2, size / 2 - 11, 2.2, 0, Math.PI * 2);
      ctx.fill();
    },
  });
  return ladyFrogGraphicCache;
}

export function getVehicleGraphic(
  kind: VehicleKind,
  width: number,
  height: number,
  direction: -1 | 1,
): Canvas {
  const key = `${kind}:${String(width)}x${String(height)}:${String(direction)}`;
  const existing = vehicleCache.get(key);
  if (existing) {
    return existing;
  }

  const pad = 6;
  const cw = width + pad * 2;
  const ch = height + pad * 2;

  const graphic = createCrispCanvas({
    width: cw,
    height: ch,
    cache: true,
    draw: (ctx: CanvasRenderingContext2D) => {
      ctx.save();
      ctx.translate(cw / 2, ch / 2);
      // Draw canonical vehicle facing RIGHT (+1), mirror horizontally for LEFT (-1)
      if (direction < 0) {
        ctx.scale(-1, 1);
      }

      const hw = width / 2;
      const hh = height / 2;

      // Ground shadow
      ctx.fillStyle = "rgba(5, 8, 16, 0.42)";
      traceRoundedRect(ctx, -hw + 2, -hh + 3, width, height, 6);
      ctx.fill();

      // Tires sticking out slightly
      ctx.fillStyle = "#090d14";
      const wheelW = kind === "semi" ? 14 : 11;
      ctx.fillRect(-hw + 8, -hh - 2, wheelW, 4);
      ctx.fillRect(-hw + 8, hh - 2, wheelW, 4);
      ctx.fillRect(hw - 8 - wheelW, -hh - 2, wheelW, 4);
      ctx.fillRect(hw - 8 - wheelW, hh - 2, wheelW, 4);

      if (kind === "semi") {
        // Rear cargo trailer
        const trailerW = width - 34;
        traceRoundedRect(ctx, -hw, -hh, trailerW, height, 4);
        ctx.fillStyle = "#f1f5f9";
        ctx.fill();
        ctx.lineWidth = 1.8;
        ctx.strokeStyle = "#1e293b";
        ctx.stroke();

        // Bold crimson & blue trailer livery stripes
        ctx.fillStyle = "#2563eb";
        ctx.fillRect(-hw + 4, -hh + 4, trailerW - 8, 5);
        ctx.fillRect(-hw + 4, hh - 9, trailerW - 8, 5);
        ctx.fillStyle = "#ef4444";
        ctx.fillRect(-hw + 4, -3, trailerW - 8, 6);

        // Trailer vertical roof ribs
        ctx.strokeStyle = "rgba(15, 23, 42, 0.16)";
        ctx.lineWidth = 1;
        for (let rx = -hw + 14; rx < -hw + trailerW - 8; rx += 12) {
          ctx.beginPath();
          ctx.moveTo(rx, -hh + 2);
          ctx.lineTo(rx, hh - 2);
          ctx.stroke();
        }

        // Hitch connector
        ctx.fillStyle = "#334155";
        ctx.fillRect(-hw + trailerW, -6, 6, 12);

        // Front heavy tractor cab
        const cabX = -hw + trailerW + 5;
        const cabW = width - trailerW - 5;
        traceRoundedRect(ctx, cabX, -hh + 2, cabW, height - 4, 6);
        ctx.fillStyle = "#1d4ed8";
        ctx.fill();
        ctx.lineWidth = 1.8;
        ctx.strokeStyle = "#0f172a";
        ctx.stroke();

        // Windshield
        traceRoundedRect(ctx, cabX + cabW - 12, -hh + 6, 8, height - 12, 2);
        ctx.fillStyle = "#0f172a";
        ctx.fill();

        // Headlights & taillights
        ctx.fillStyle = "#fef08a";
        ctx.fillRect(hw - 3, -hh + 5, 3, 6);
        ctx.fillRect(hw - 3, hh - 11, 3, 6);
        ctx.fillStyle = "#ef4444";
        ctx.fillRect(-hw, -hh + 4, 3, 6);
        ctx.fillRect(-hw, hh - 10, 3, 6);
      } else if (kind === "bulldozer") {
        // Chunky treads
        ctx.fillStyle = "#1e293b";
        ctx.fillRect(-hw + 2, -hh - 2, width - 14, 6);
        ctx.fillRect(-hw + 2, hh - 4, width - 14, 6);

        // Main tractor body
        traceRoundedRect(ctx, -hw + 2, -hh + 3, width - 15, height - 6, 5);
        ctx.fillStyle = "#f59e0b";
        ctx.fill();
        ctx.lineWidth = 1.8;
        ctx.strokeStyle = "#78350f";
        ctx.stroke();

        // Black/yellow hazard stripes on rear
        ctx.fillStyle = "#111827";
        ctx.fillRect(-hw + 6, -hh + 6, 6, height - 12);

        // Roll cage cab
        traceRoundedRect(ctx, -10, -hh + 6, 18, height - 12, 3);
        ctx.fillStyle = "#0f172a";
        ctx.fill();
        ctx.strokeStyle = "#fbbf24";
        ctx.lineWidth = 1.6;
        ctx.stroke();

        // Heavy steel front bulldozer blade
        ctx.fillStyle = "#cbd5e1";
        ctx.strokeStyle = "#334155";
        ctx.lineWidth = 1.6;
        traceRoundedRect(ctx, hw - 11, -hh - 1, 10, height + 2, 3);
        ctx.fill();
        ctx.stroke();
      } else if (kind === "racecar") {
        // Rear aerodynamic wing
        ctx.fillStyle = "#f8fafc";
        ctx.strokeStyle = "#7f1d1d";
        ctx.lineWidth = 1.4;
        ctx.fillRect(-hw, -hh + 1, 8, height - 2);
        ctx.strokeRect(-hw, -hh + 1, 8, height - 2);

        // Sleek tapered F1/GT chassis
        traceRoundedRect(ctx, -hw + 5, -hh + 3, width - 8, height - 6, 10);
        ctx.fillStyle = "#ef4444";
        ctx.fill();
        ctx.lineWidth = 1.8;
        ctx.strokeStyle = "#450a0a";
        ctx.stroke();

        // White twin center racing stripes
        ctx.fillStyle = "#f8fafc";
        ctx.fillRect(-hw + 8, -3.5, width - 14, 2.5);
        ctx.fillRect(-hw + 8, 1, width - 14, 2.5);

        // Cockpit canopy
        traceRoundedRect(ctx, -7, -6, 16, 12, 5);
        ctx.fillStyle = "#090d16";
        ctx.fill();

        // Bright headlights
        ctx.fillStyle = "#fef08a";
        ctx.fillRect(hw - 5, -hh + 6, 4, 5);
        ctx.fillRect(hw - 5, hh - 11, 4, 5);
      } else if (kind === "sedan") {
        traceRoundedRect(ctx, -hw, -hh + 1, width, height - 2, 8);
        ctx.fillStyle = "#2dd4bf";
        ctx.fill();
        ctx.lineWidth = 1.8;
        ctx.strokeStyle = "#115e59";
        ctx.stroke();

        // Cabin & windshields
        traceRoundedRect(ctx, -hw + 12, -hh + 5, width - 26, height - 10, 5);
        ctx.fillStyle = "#0f172a";
        ctx.fill();
        traceRoundedRect(ctx, -hw + 17, -hh + 7, width - 38, height - 14, 3);
        ctx.fillStyle = "#5eead4";
        ctx.fill();

        // Headlights & taillights
        ctx.fillStyle = "#fef08a";
        ctx.fillRect(hw - 3, -hh + 4, 3, 6);
        ctx.fillRect(hw - 3, hh - 10, 3, 6);
        ctx.fillStyle = "#ef4444";
        ctx.fillRect(-hw, -hh + 4, 3, 6);
        ctx.fillRect(-hw, hh - 10, 3, 6);
      } else {
        // Compact Yellow Cab / Hatchback
        traceRoundedRect(ctx, -hw, -hh + 1, width, height - 2, 8);
        ctx.fillStyle = "#facc15";
        ctx.fill();
        ctx.lineWidth = 1.8;
        ctx.strokeStyle = "#854d0e";
        ctx.stroke();

        // Cabin glass
        traceRoundedRect(ctx, -hw + 10, -hh + 5, width - 22, height - 10, 5);
        ctx.fillStyle = "#0f172a";
        ctx.fill();
        traceRoundedRect(ctx, -hw + 15, -hh + 7, width - 33, height - 14, 3);
        ctx.fillStyle = "#fde047";
        ctx.fill();

        // Taxi roof sign
        ctx.fillStyle = "#f8fafc";
        ctx.fillRect(-4, -5, 7, 10);
        ctx.fillStyle = "#0f172a";
        ctx.fillRect(-2, -3, 3, 6);

        // Headlights & taillights
        ctx.fillStyle = "#fef9c3";
        ctx.fillRect(hw - 3, -hh + 4, 3, 6);
        ctx.fillRect(hw - 3, hh - 10, 3, 6);
        ctx.fillStyle = "#ef4444";
        ctx.fillRect(-hw, -hh + 4, 3, 6);
        ctx.fillRect(-hw, hh - 10, 3, 6);
      }

      ctx.restore();
    },
  });

  vehicleCache.set(key, graphic);
  return graphic;
}

export function getLogGraphic(width: number, height: number): Canvas {
  const w = Math.round(width);
  const h = Math.round(height);
  const key = `${String(w)}x${String(h)}`;
  const existing = logCache.get(key);
  if (existing) {
    return existing;
  }

  const pad = 4;
  const cw = w + pad * 2;
  const ch = h + pad * 2;

  const graphic = createCrispCanvas({
    width: cw,
    height: ch,
    cache: true,
    draw: (ctx: CanvasRenderingContext2D) => {
      const x = pad;
      const y = pad;
      const r = h / 2;

      // Subtle water wake shadow below log
      ctx.fillStyle = "rgba(4, 24, 46, 0.36)";
      traceRoundedRect(ctx, x + 2, y + 3, w, h, r);
      ctx.fill();

      // Timber body with warm vertical wood gradient
      const grad = ctx.createLinearGradient(0, y, 0, y + h);
      grad.addColorStop(0, "#b45309");
      grad.addColorStop(0.32, "#92400e");
      grad.addColorStop(0.75, "#78350f");
      grad.addColorStop(1, "#451a03");
      traceRoundedRect(ctx, x, y, w, h, r);
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#451a03";
      ctx.stroke();

      // Top bark highlight strip
      ctx.fillStyle = "rgba(251, 191, 36, 0.22)";
      traceRoundedRect(ctx, x + 12, y + 4, Math.max(12, w - 24), 5, 2.5);
      ctx.fill();

      // Bark grain ridges
      ctx.strokeStyle = "rgba(69, 26, 3, 0.55)";
      ctx.lineWidth = 1.5;
      for (let gx = x + 24; gx < x + w - 24; gx += 34) {
        ctx.beginPath();
        ctx.moveTo(gx, y + 12);
        ctx.lineTo(gx + 16, y + 12);
        ctx.moveTo(gx + 8, y + h - 10);
        ctx.lineTo(gx + 22, y + h - 10);
        ctx.stroke();
      }

      // Cut timber ring ends on left & right caps
      for (const ex of [x + 11, x + w - 11]) {
        ctx.fillStyle = "#d97706";
        ctx.beginPath();
        ctx.ellipse(ex, y + r, 7, r - 4, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "#78350f";
        ctx.lineWidth = 1.2;
        ctx.stroke();
        ctx.beginPath();
        ctx.ellipse(ex, y + r, 3.2, (r - 4) * 0.48, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
    },
  });

  logCache.set(key, graphic);
  return graphic;
}

export function getTurtleGroupGraphic(
  count: 2 | 3,
  width: number,
  height: number,
  direction: -1 | 1,
  diveState: TurtleDiveState,
): Canvas {
  const key = `${String(count)}:${String(width)}x${String(height)}:${String(direction)}:${diveState}`;
  const existing = turtleCache.get(key);
  if (existing) {
    return existing;
  }

  const pad = 6;
  const cw = width + pad * 2;
  const ch = height + pad * 2;

  const graphic = createCrispCanvas({
    width: cw,
    height: ch,
    cache: true,
    draw: (ctx: CanvasRenderingContext2D) => {
      const slotW = width / count;
      const cy = ch / 2;

      for (let i = 0; i < count; i += 1) {
        const cx = pad + slotW * (i + 0.5);
        ctx.save();
        ctx.translate(cx, cy);
        if (direction < 0) {
          ctx.scale(-1, 1);
        }

        if (diveState === "submerged") {
          // Faint underwater bubble ripples indicating an unsafe submerged turtle
          ctx.strokeStyle = "rgba(125, 211, 252, 0.52)";
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(0, 0, 12, 0, Math.PI * 2);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(-5, -4, 3.2, 0, Math.PI * 2);
          ctx.arc(6, 4, 2.5, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
          continue;
        }

        const isWarning = diveState === "warning";

        // Water ring around diving/warning turtles
        if (isWarning) {
          ctx.strokeStyle = "rgba(224, 242, 254, 0.88)";
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.ellipse(0, 0, 20, 16, 0, 0, Math.PI * 2);
          ctx.stroke();
          ctx.globalAlpha = 0.68;
        }

        // Swimming flippers
        ctx.fillStyle = "#16a34a";
        ctx.strokeStyle = "#052e16";
        ctx.lineWidth = 1.4;
        for (const fy of [-11, 11]) {
          ctx.beginPath();
          ctx.ellipse(5, fy, 6, 3.6, fy < 0 ? -0.45 : 0.45, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.beginPath();
          ctx.ellipse(-9, fy * 0.85, 5, 3, fy < 0 ? 0.4 : -0.4, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }

        // Tail
        ctx.beginPath();
        ctx.moveTo(-15, -2);
        ctx.lineTo(-21, 0);
        ctx.lineTo(-15, 2);
        ctx.closePath();
        ctx.fill();

        // Head protruding forward
        ctx.beginPath();
        ctx.ellipse(16, 0, 5.5, 4.4, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#fef08a";
        ctx.beginPath();
        ctx.arc(18, -2, 1.3, 0, Math.PI * 2);
        ctx.arc(18, 2, 1.3, 0, Math.PI * 2);
        ctx.fill();

        // Vibrant crimson/orange hexagonal shell
        ctx.fillStyle = isWarning ? "#fb923c" : "#ea580c";
        ctx.strokeStyle = "#7c2d12";
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.ellipse(-1, 0, 14.5, 11.5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Inner hexagonal shell pattern
        ctx.fillStyle = isWarning ? "#fed7aa" : "#f97316";
        ctx.beginPath();
        ctx.moveTo(-7, -5);
        ctx.lineTo(5, -5);
        ctx.lineTo(8, 0);
        ctx.lineTo(5, 5);
        ctx.lineTo(-7, 5);
        ctx.lineTo(-10, 0);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = "#9a3412";
        ctx.lineWidth = 1.1;
        ctx.stroke();

        ctx.restore();
      }
    },
  });

  turtleCache.set(key, graphic);
  return graphic;
}

export function getCrocodileGraphic(
  width: number,
  height: number,
  direction: -1 | 1,
  jawsOpen: boolean,
): Canvas {
  const w = Math.round(width);
  const h = Math.round(height);
  const key = `${String(w)}x${String(h)}:${String(direction)}:${jawsOpen ? "open" : "closed"}`;
  const existing = crocCache.get(key);
  if (existing) {
    return existing;
  }

  const pad = 6;
  const cw = w + pad * 2;
  const ch = h + pad * 2;

  const graphic = createCrispCanvas({
    width: cw,
    height: ch,
    cache: true,
    draw: (ctx: CanvasRenderingContext2D) => {
      ctx.save();
      ctx.translate(cw / 2, ch / 2);
      if (direction < 0) {
        ctx.scale(-1, 1);
      }

      const hw = w / 2;
      const hh = h / 2;

      // Water shadow
      ctx.fillStyle = "rgba(4, 24, 46, 0.38)";
      ctx.beginPath();
      ctx.ellipse(0, 3, hw - 4, hh - 2, 0, 0, Math.PI * 2);
      ctx.fill();

      // Feet paddling at sides
      ctx.fillStyle = "#15803d";
      ctx.strokeStyle = "#052e16";
      ctx.lineWidth = 1.5;
      for (const fx of [-hw * 0.32, hw * 0.14]) {
        for (const fy of [-hh + 3, hh - 3]) {
          ctx.beginPath();
          ctx.ellipse(fx, fy, 8, 4.5, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      }

      // Tapered scaly tail + armored body (safe rideable rear ~65%)
      ctx.fillStyle = "#166534";
      ctx.strokeStyle = "#052e16";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-hw + 2, 0);
      ctx.quadraticCurveTo(-hw * 0.45, -hh + 2, hw * 0.36, -hh + 5);
      ctx.lineTo(hw * 0.44, 0);
      ctx.lineTo(hw * 0.36, hh - 5);
      ctx.quadraticCurveTo(-hw * 0.45, hh - 2, -hw + 2, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Lighter safe dorsal ridge plates along back
      ctx.fillStyle = "#22c55e";
      for (let sx = -hw + 24; sx < hw * 0.25; sx += 16) {
        ctx.beginPath();
        ctx.ellipse(sx, 0, 5.5, 6.5, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      // Snapping crocodile head & jaws (deadly front ~35%)
      const headX = hw * 0.34;
      const headLen = hw - headX - 2;
      if (jawsOpen) {
        // Wide open crimson mouth with sharp white teeth
        ctx.fillStyle = "#dc2626";
        ctx.beginPath();
        ctx.moveTo(headX, -9);
        ctx.lineTo(hw - 2, -14);
        ctx.lineTo(hw - 2, 14);
        ctx.lineTo(headX, 9);
        ctx.closePath();
        ctx.fill();

        // Sharp white teeth along upper and lower jaw rims
        ctx.fillStyle = "#ffffff";
        for (let tx = headX + 8; tx < hw - 5; tx += 8) {
          ctx.beginPath();
          ctx.moveTo(tx, -11);
          ctx.lineTo(tx + 3, -5);
          ctx.lineTo(tx + 6, -11);
          ctx.fill();
          ctx.beginPath();
          ctx.moveTo(tx, 11);
          ctx.lineTo(tx + 3, 5);
          ctx.lineTo(tx + 6, 11);
          ctx.fill();
        }
      } else {
        traceRoundedRect(ctx, headX, -10, headLen, 20, 7);
        ctx.fillStyle = "#15803d";
        ctx.fill();
        ctx.strokeStyle = "#052e16";
        ctx.lineWidth = 1.8;
        ctx.stroke();

        // Subtle teeth hint along snout edge
        ctx.fillStyle = "#f8fafc";
        for (let tx = headX + 10; tx < hw - 8; tx += 10) {
          ctx.fillRect(tx, -11, 3, 2);
          ctx.fillRect(tx, 9, 3, 2);
        }
      }

      // Menacing glowing yellow eyes
      for (const ey of [-7, 7]) {
        ctx.fillStyle = "#facc15";
        ctx.beginPath();
        ctx.arc(headX + 8, ey, 3.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#090d16";
        ctx.fillRect(headX + 7.5, ey - 2.6, 1.6, 5.2);
      }

      ctx.restore();
    },
  });

  crocCache.set(key, graphic);
  return graphic;
}

export function getSnakeGraphic(direction: -1 | 1): Canvas {
  const key = String(direction);
  const existing = snakeCache.get(key);
  if (existing) {
    return existing;
  }

  const width = 58;
  const height = 24;
  const graphic = createCrispCanvas({
    width,
    height,
    cache: true,
    draw: (ctx: CanvasRenderingContext2D) => {
      ctx.save();
      ctx.translate(width / 2, height / 2);
      if (direction < 0) {
        ctx.scale(-1, 1);
      }

      // Forked red tongue
      ctx.strokeStyle = "#ef4444";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(22, 0);
      ctx.lineTo(27, -3);
      ctx.moveTo(22, 0);
      ctx.lineTo(27, 3);
      ctx.stroke();

      // Undulating coral/amber snake body
      ctx.lineCap = "round";
      ctx.strokeStyle = "#7c2d12";
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.moveTo(-22, 2);
      ctx.bezierCurveTo(-12, -8, -4, 8, 6, -4);
      ctx.bezierCurveTo(12, -8, 16, 4, 20, 0);
      ctx.stroke();

      ctx.strokeStyle = "#f97316";
      ctx.lineWidth = 7;
      ctx.stroke();

      // Bright yellow warning stripes along body
      ctx.strokeStyle = "#fde047";
      ctx.lineWidth = 3;
      ctx.setLineDash([4, 6]);
      ctx.stroke();
      ctx.setLineDash([]);

      // Viper head with glowing yellow eyes
      ctx.fillStyle = "#ea580c";
      ctx.strokeStyle = "#7c2d12";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.ellipse(20, 0, 6.5, 5.2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#fef08a";
      ctx.beginPath();
      ctx.arc(21.5, -2.2, 1.4, 0, Math.PI * 2);
      ctx.arc(21.5, 2.2, 1.4, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    },
  });

  snakeCache.set(key, graphic);
  return graphic;
}
