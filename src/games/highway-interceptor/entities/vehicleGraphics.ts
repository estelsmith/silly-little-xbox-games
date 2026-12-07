import type { Canvas } from "excalibur";
import { createCrispCanvas, traceRoundedRect } from "../../../shared/ui.ts";
import {
  CIVILIAN_SPECS,
  ENEMY_SPECS,
  PLAYER_HEIGHT,
  PLAYER_WIDTH,
  VAN_HEIGHT,
  VAN_WIDTH,
  type CivilianArchetype,
  type EnemyArchetype,
} from "../config.ts";
import type { RoadHazardKind } from "../components/hazardComponent.ts";
import type { HighwayProjectileKind } from "../components/projectileComponent.ts";

const spriteCache = new Map<string, Canvas>();

function getOrCreateSprite(
  key: string,
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D) => void,
): Canvas {
  const existing = spriteCache.get(key);
  if (existing) {
    return existing;
  }
  const canvas = createCrispCanvas({ width, height, draw });
  spriteCache.set(key, canvas);
  return canvas;
}

function drawWheelWells(
  ctx: CanvasRenderingContext2D,
  cx: number,
  w: number,
  h: number,
  offsetY: number,
): void {
  const wheelW = 5;
  const wheelH = 14;
  ctx.fillStyle = "#090d14";
  ctx.fillRect(cx - w / 2 - 2, offsetY - h * 0.34, wheelW, wheelH);
  ctx.fillRect(cx + w / 2 - 3, offsetY - h * 0.34, wheelW, wheelH);
  ctx.fillRect(cx - w / 2 - 2, offsetY + h * 0.18, wheelW, wheelH);
  ctx.fillRect(cx + w / 2 - 3, offsetY + h * 0.18, wheelW, wheelH);
}

export function getPlayerVehicleGraphic(hasRockets: boolean, braking: boolean): Canvas {
  const key = `player:${hasRockets ? "r" : "n"}:${braking ? "b" : "c"}`;
  const cw = PLAYER_WIDTH + 18;
  const ch = PLAYER_HEIGHT + 24;
  return getOrCreateSprite(key, cw, ch, (ctx) => {
    const cx = cw / 2;
    const cy = ch / 2 + 2;
    const w = PLAYER_WIDTH;
    const h = PLAYER_HEIGHT;

    // Ground drop shadow
    ctx.fillStyle = "rgba(2, 6, 23, 0.45)";
    traceRoundedRect(ctx, cx - w / 2 + 3, cy - h / 2 + 5, w, h, 10);
    ctx.fill();

    // Headlight beams ahead
    const beamGrad = ctx.createLinearGradient(cx, cy - h / 2, cx, cy - h / 2 - 14);
    beamGrad.addColorStop(0, "rgba(186, 230, 253, 0.55)");
    beamGrad.addColorStop(1, "rgba(186, 230, 253, 0)");
    ctx.fillStyle = beamGrad;
    ctx.beginPath();
    ctx.moveTo(cx - 13, cy - h / 2 + 2);
    ctx.lineTo(cx - 18, cy - h / 2 - 13);
    ctx.lineTo(cx - 5, cy - h / 2 - 13);
    ctx.lineTo(cx - 7, cy - h / 2 + 2);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(cx + 7, cy - h / 2 + 2);
    ctx.lineTo(cx + 5, cy - h / 2 - 13);
    ctx.lineTo(cx + 18, cy - h / 2 - 13);
    ctx.lineTo(cx + 13, cy - h / 2 + 2);
    ctx.closePath();
    ctx.fill();

    drawWheelWells(ctx, cx, w, h, cy);

    // Sleek G-6155 Spy Interceptor pearl-white aerodynamic wedge chassis
    const bodyGrad = ctx.createLinearGradient(cx - w / 2, cy, cx + w / 2, cy);
    bodyGrad.addColorStop(0, "#cbd5e1");
    bodyGrad.addColorStop(0.5, "#f8fafc");
    bodyGrad.addColorStop(1, "#cbd5e1");
    ctx.fillStyle = bodyGrad;
    traceRoundedRect(ctx, cx - w / 2, cy - h / 2, w, h, 11);
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#1e293b";
    ctx.stroke();

    // Twin cyan/navy spy hood racing stripes
    ctx.fillStyle = "#0284c7";
    ctx.fillRect(cx - 5, cy - h / 2 + 3, 3.5, h - 10);
    ctx.fillRect(cx + 1.5, cy - h / 2 + 3, 3.5, h - 10);

    // Twin forward machine gun barrels
    ctx.fillStyle = "#334155";
    ctx.fillRect(cx - 12, cy - h / 2 - 6, 3.5, 9);
    ctx.fillRect(cx + 8.5, cy - h / 2 - 6, 3.5, 9);
    ctx.fillStyle = "#94a3b8";
    ctx.fillRect(cx - 11.2, cy - h / 2 - 6, 1.5, 5);
    ctx.fillRect(cx + 9.3, cy - h / 2 - 6, 1.5, 5);

    // Tinted wrap-around windshield & rear louver deck
    ctx.fillStyle = "#0f172a";
    traceRoundedRect(ctx, cx - w * 0.36, cy - h * 0.16, w * 0.72, h * 0.34, 6);
    ctx.fill();
    ctx.fillStyle = "rgba(56, 189, 248, 0.35)";
    traceRoundedRect(ctx, cx - w * 0.3, cy - h * 0.13, w * 0.6, h * 0.12, 3);
    ctx.fill();

    // Rear engine louvers
    ctx.fillStyle = "#334155";
    for (let i = 0; i < 3; i += 1) {
      ctx.fillRect(cx - 10, cy + h * 0.22 + i * 5, 20, 2.2);
    }

    // Rear spoiler
    ctx.fillStyle = "#0f172a";
    traceRoundedRect(ctx, cx - w / 2 + 1, cy + h / 2 - 7, w - 2, 5, 2);
    ctx.fill();

    // Taillights / bright brake lights
    ctx.fillStyle = braking ? "#ff2a2a" : "#b91c1c";
    ctx.fillRect(cx - w / 2 + 4, cy + h / 2 - 2.5, 11, 3.5);
    ctx.fillRect(cx + w / 2 - 15, cy + h / 2 - 2.5, 11, 3.5);
    if (braking) {
      ctx.fillStyle = "rgba(239, 68, 68, 0.55)";
      ctx.beginPath();
      ctx.arc(cx - 11, cy + h / 2 + 2, 7, 0, Math.PI * 2);
      ctx.arc(cx + 11, cy + h / 2 + 2, 7, 0, Math.PI * 2);
      ctx.fill();
    }

    // Optional roof-mounted twin rocket launcher pod
    if (hasRockets) {
      ctx.fillStyle = "#1e293b";
      traceRoundedRect(ctx, cx - 10, cy - 10, 20, 18, 3);
      ctx.fill();
      ctx.strokeStyle = "#fb923c";
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.fillStyle = "#f97316";
      ctx.fillRect(cx - 7, cy - 14, 4.5, 9);
      ctx.fillRect(cx + 2.5, cy - 14, 4.5, 9);
    }
  });
}

export function getEnemyVehicleGraphic(archetype: EnemyArchetype): Canvas {
  const spec = ENEMY_SPECS[archetype];
  const cw = spec.width + 24;
  const ch = spec.height + 16;
  return getOrCreateSprite(`enemy:${archetype}`, cw, ch, (ctx) => {
    const cx = cw / 2;
    const cy = ch / 2;
    const w = spec.width;
    const h = spec.height;

    // Shadow
    ctx.fillStyle = "rgba(2, 6, 23, 0.45)";
    traceRoundedRect(ctx, cx - w / 2 + 3, cy - h / 2 + 5, w, h, 8);
    ctx.fill();

    drawWheelWells(ctx, cx, w, h, cy);

    if (archetype === "switcher") {
      // Aggressive crimson wedge pursuit coupe
      ctx.fillStyle = "#dc2626";
      traceRoundedRect(ctx, cx - w / 2, cy - h / 2, w, h, 9);
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#450a0a";
      ctx.stroke();

      // Black hood & gold stripe
      ctx.fillStyle = "#18181b";
      ctx.fillRect(cx - 6, cy - h / 2 + 2, 12, h - 4);
      ctx.fillStyle = "#facc15";
      ctx.fillRect(cx - 1.5, cy - h / 2 + 3, 3, h - 6);

      // Windshield
      ctx.fillStyle = "#090d14";
      traceRoundedRect(ctx, cx - w * 0.34, cy - h * 0.16, w * 0.68, h * 0.32, 5);
      ctx.fill();

      // Headlights
      ctx.fillStyle = "#fef08a";
      ctx.fillRect(cx - w / 2 + 4, cy - h / 2 + 1, 8, 3);
      ctx.fillRect(cx + w / 2 - 12, cy - h / 2 + 1, 8, 3);
      return;
    }

    if (archetype === "enforcer") {
      // Heavy armored steel/obsidian SUV with bullbar and red lightbar
      ctx.fillStyle = "#334155";
      traceRoundedRect(ctx, cx - w / 2, cy - h / 2, w, h, 6);
      ctx.fill();
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = "#0f172a";
      ctx.stroke();

      // Armored hood plates
      ctx.fillStyle = "#475569";
      traceRoundedRect(ctx, cx - w / 2 + 5, cy - h / 2 + 6, w - 10, h - 12, 4);
      ctx.fill();

      // Heavy steel ramming bullbar on front & rear
      ctx.fillStyle = "#cbd5e1";
      ctx.fillRect(cx - w / 2 - 2, cy - h / 2 - 3, w + 4, 5);
      ctx.fillRect(cx - w / 2 - 1, cy + h / 2 - 2, w + 2, 4);

      // Armored cabin & windshield slit
      ctx.fillStyle = "#0f172a";
      ctx.fillRect(cx - w * 0.34, cy - h * 0.2, w * 0.68, 10);
      ctx.fillRect(cx - w * 0.34, cy + h * 0.16, w * 0.68, 8);

      // Flashing red/crimson roof lightbar
      ctx.fillStyle = "#ef4444";
      ctx.fillRect(cx - 14, cy - 3, 12, 6);
      ctx.fillStyle = "#f97316";
      ctx.fillRect(cx + 2, cy - 3, 12, 6);
      return;
    }

    if (archetype === "tire_slasher") {
      // Protruding metallic wheel-hub tire slashers!
      ctx.fillStyle = "#e2e8f0";
      ctx.strokeStyle = "#0f172a";
      ctx.lineWidth = 1.2;
      const spikeYs = [cy - h * 0.24, cy + h * 0.24];
      for (const sy of spikeYs) {
        // Left spike
        ctx.beginPath();
        ctx.moveTo(cx - w / 2, sy - 5);
        ctx.lineTo(cx - w / 2 - 10, sy);
        ctx.lineTo(cx - w / 2, sy + 5);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // Right spike
        ctx.beginPath();
        ctx.moveTo(cx + w / 2, sy - 5);
        ctx.lineTo(cx + w / 2 + 10, sy);
        ctx.lineTo(cx + w / 2, sy + 5);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }

      // Charcoal & amber muscle car chassis
      ctx.fillStyle = "#27272a";
      traceRoundedRect(ctx, cx - w / 2, cy - h / 2, w, h, 8);
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#f59e0b";
      ctx.stroke();

      // Amber racing chevrons
      ctx.fillStyle = "#f59e0b";
      ctx.beginPath();
      ctx.moveTo(cx, cy - h / 2 + 5);
      ctx.lineTo(cx + 12, cy - h / 2 + 18);
      ctx.lineTo(cx + 6, cy - h / 2 + 18);
      ctx.lineTo(cx, cy - h / 2 + 11);
      ctx.lineTo(cx - 6, cy - h / 2 + 18);
      ctx.lineTo(cx - 12, cy - h / 2 + 18);
      ctx.closePath();
      ctx.fill();

      // Windshield
      ctx.fillStyle = "#090d14";
      traceRoundedRect(ctx, cx - w * 0.34, cy - h * 0.12, w * 0.68, h * 0.3, 5);
      ctx.fill();
      return;
    }

    // road_lord: Heavy olive/orange assault gunship truck
    ctx.fillStyle = "#3f4f3c";
    traceRoundedRect(ctx, cx - w / 2, cy - h / 2, w, h, 7);
    ctx.fill();
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = "#1a2419";
    ctx.stroke();

    // Cab & armored cargo bay
    ctx.fillStyle = "#1e293b";
    ctx.fillRect(cx - w * 0.38, cy - h * 0.34, w * 0.76, 12);
    ctx.fillStyle = "#2b3828";
    traceRoundedRect(ctx, cx - w / 2 + 5, cy - h * 0.14, w - 10, h * 0.56, 4);
    ctx.fill();

    // Hazard stripes & rear turret pod
    ctx.fillStyle = "#ea580c";
    ctx.fillRect(cx - w / 2 + 6, cy + h * 0.34, w - 12, 6);
    ctx.beginPath();
    ctx.arc(cx, cy + h * 0.1, 11, 0, Math.PI * 2);
    ctx.fillStyle = "#18181b";
    ctx.fill();
    ctx.strokeStyle = "#f97316";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = "#cbd5e1";
    ctx.fillRect(cx - 2.5, cy + h * 0.1, 5, 16);
  });
}

export function getCivilianVehicleGraphic(archetype: CivilianArchetype): Canvas {
  const spec = CIVILIAN_SPECS[archetype];
  const cw = spec.width + 14;
  const ch = spec.height + 14;
  return getOrCreateSprite(`civ:${archetype}`, cw, ch, (ctx) => {
    const cx = cw / 2;
    const cy = ch / 2;
    const w = spec.width;
    const h = spec.height;

    const palette: Record<CivilianArchetype, { body: string; roof: string; stroke: string }> = {
      sedan_blue: { body: "#38bdf8", roof: "#7dd3fc", stroke: "#0369a1" },
      hatch_yellow: { body: "#facc15", roof: "#fef08a", stroke: "#a16207" },
      coupe_mint: { body: "#34d399", roof: "#a7f3d0", stroke: "#047857" },
      van_cream: { body: "#f5efe6", roof: "#fffbeb", stroke: "#78716c" },
    };
    const colors = palette[archetype];

    // Drop shadow
    ctx.fillStyle = "rgba(2, 6, 23, 0.38)";
    traceRoundedRect(ctx, cx - w / 2 + 3, cy - h / 2 + 4, w, h, 8);
    ctx.fill();

    drawWheelWells(ctx, cx, w, h, cy);

    // Friendly rounded body
    ctx.fillStyle = colors.body;
    traceRoundedRect(ctx, cx - w / 2, cy - h / 2, w, h, 9);
    ctx.fill();
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = colors.stroke;
    ctx.stroke();

    // Windshield + rear glass
    ctx.fillStyle = "#1e293b";
    traceRoundedRect(ctx, cx - w * 0.36, cy - h * 0.2, w * 0.72, h * 0.44, 5);
    ctx.fill();

    // Lighter roof panel
    ctx.fillStyle = colors.roof;
    traceRoundedRect(ctx, cx - w * 0.3, cy - h * 0.08, w * 0.6, h * 0.24, 4);
    ctx.fill();

    // Headlights & taillights
    ctx.fillStyle = "#fef9c3";
    ctx.fillRect(cx - w / 2 + 4, cy - h / 2 + 1, 7, 2.5);
    ctx.fillRect(cx + w / 2 - 11, cy - h / 2 + 1, 7, 2.5);
    ctx.fillStyle = "#ef4444";
    ctx.fillRect(cx - w / 2 + 4, cy + h / 2 - 3, 7, 2.5);
    ctx.fillRect(cx + w / 2 - 11, cy + h / 2 - 3, 7, 2.5);
  });
}

export function getWeaponsVanGraphic(rampOpen: boolean): Canvas {
  const key = `van:${rampOpen ? "open" : "closed"}`;
  const cw = VAN_WIDTH + 20;
  const ch = VAN_HEIGHT + 44;
  return getOrCreateSprite(key, cw, ch, (ctx) => {
    const cx = cw / 2;
    const top = 10;
    const w = VAN_WIDTH;
    const cabH = 42;
    const trailerTop = top + cabH + 4;
    const trailerH = VAN_HEIGHT - cabH - 4;

    // Shadow
    ctx.fillStyle = "rgba(2, 6, 23, 0.5)";
    traceRoundedRect(ctx, cx - w / 2 + 4, top + 6, w, VAN_HEIGHT, 8);
    ctx.fill();

    // Semi-truck tractor cab (front)
    ctx.fillStyle = "#dc2626";
    traceRoundedRect(ctx, cx - w * 0.44, top, w * 0.88, cabH, 8);
    ctx.fill();
    ctx.strokeStyle = "#7f1d1d";
    ctx.lineWidth = 2;
    ctx.stroke();

    // Cab windshield
    ctx.fillStyle = "#0f172a";
    traceRoundedRect(ctx, cx - w * 0.34, top + 12, w * 0.68, 12, 3);
    ctx.fill();

    // Chrome exhaust stacks
    ctx.fillStyle = "#e2e8f0";
    ctx.fillRect(cx - w * 0.46, top + cabH - 8, 4, 8);
    ctx.fillRect(cx + w * 0.46 - 4, top + cabH - 8, 4, 8);

    // Long Weapons Van trailer (classic white with bold spy blue/red stripes)
    ctx.fillStyle = "#f1f5f9";
    traceRoundedRect(ctx, cx - w / 2, trailerTop, w, trailerH, 5);
    ctx.fill();
    ctx.strokeStyle = "#1e293b";
    ctx.lineWidth = 2.2;
    ctx.stroke();

    // Side & center racing stripes
    ctx.fillStyle = "#1d4ed8";
    ctx.fillRect(cx - w / 2 + 4, trailerTop + 4, 8, trailerH - 8);
    ctx.fillRect(cx + w / 2 - 12, trailerTop + 4, 8, trailerH - 8);
    ctx.fillStyle = "#ef4444";
    ctx.fillRect(cx - 5, trailerTop + 4, 10, trailerH - 8);

    // "SPY" emblem strip
    ctx.fillStyle = "#0f172a";
    ctx.fillRect(cx - 18, trailerTop + trailerH * 0.38, 36, 20);
    ctx.fillStyle = "#fde047";
    ctx.font = "800 12px Segoe UI, system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("ARMORY", cx, trailerTop + trailerH * 0.38 + 10.5);

    // Rear loading ramp!
    const rampTop = trailerTop + trailerH - 2;
    if (rampOpen) {
      const rampH = 28;
      ctx.fillStyle = "#1e293b";
      ctx.fillRect(cx - w * 0.42, rampTop, w * 0.84, rampH);
      ctx.strokeStyle = "#4ade80";
      ctx.lineWidth = 2.4;
      ctx.strokeRect(cx - w * 0.42, rampTop, w * 0.84, rampH);

      // Glowing green docking chevrons pointing into trailer
      ctx.strokeStyle = "#4ade80";
      ctx.lineWidth = 2.6;
      for (const offsetY of [9, 19]) {
        ctx.beginPath();
        ctx.moveTo(cx - 12, rampTop + offsetY + 4);
        ctx.lineTo(cx, rampTop + offsetY - 4);
        ctx.lineTo(cx + 12, rampTop + offsetY + 4);
        ctx.stroke();
      }
    } else {
      ctx.fillStyle = "#475569";
      ctx.fillRect(cx - w * 0.4, rampTop, w * 0.8, 7);
      ctx.fillStyle = "#f59e0b";
      ctx.fillRect(cx - w * 0.35, rampTop + 2, w * 0.7, 3);
    }
  });
}

export function getHazardGraphic(kind: RoadHazardKind): Canvas {
  if (kind === "smoke_cloud") {
    return getOrCreateSprite("hazard:smoke", 110, 110, (ctx) => {
      const cx = 55;
      const cy = 55;
      const puffs = [
        { x: 0, y: 0, r: 34, a: 0.72 },
        { x: -18, y: -10, r: 24, a: 0.6 },
        { x: 18, y: -6, r: 22, a: 0.6 },
        { x: -12, y: 16, r: 22, a: 0.56 },
        { x: 16, y: 14, r: 24, a: 0.56 },
      ];
      for (const p of puffs) {
        const g = ctx.createRadialGradient(cx + p.x, cy + p.y, 4, cx + p.x, cy + p.y, p.r);
        g.addColorStop(0, `rgba(241, 245, 249, ${String(p.a)})`);
        g.addColorStop(0.65, `rgba(148, 163, 184, ${String(p.a * 0.75)})`);
        g.addColorStop(1, "rgba(100, 116, 139, 0)");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(cx + p.x, cy + p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
      }
    });
  }

  const isPlayerOil = kind === "player_oil";
  return getOrCreateSprite(`hazard:${kind}`, 86, 86, (ctx) => {
    const cx = 43;
    const cy = 43;

    // Glossy irregular oil puddle
    ctx.fillStyle = isPlayerOil ? "#140b24" : "#0b0f19";
    ctx.beginPath();
    ctx.ellipse(cx, cy, 32, 24, 0.25, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(cx + 12, cy - 10, 16, 12, -0.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(cx - 14, cy + 10, 15, 11, 0.5, 0, Math.PI * 2);
    ctx.fill();

    // Iridescent sheen
    ctx.strokeStyle = isPlayerOil ? "rgba(192, 132, 252, 0.85)" : "rgba(56, 189, 248, 0.55)";
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.ellipse(cx - 3, cy - 2, 22, 14, 0.2, 0.3, Math.PI * 1.45);
    ctx.stroke();

    ctx.strokeStyle = isPlayerOil ? "rgba(232, 121, 249, 0.65)" : "rgba(250, 204, 21, 0.45)";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.ellipse(cx + 4, cy + 4, 14, 8, -0.3, Math.PI * 0.2, Math.PI * 1.3);
    ctx.stroke();
  });
}

export function getProjectileGraphic(kind: HighwayProjectileKind): Canvas {
  if (kind === "rocket") {
    return getOrCreateSprite("proj:rocket", 22, 42, (ctx) => {
      const cx = 11;
      // Exhaust flame
      ctx.fillStyle = "#f97316";
      ctx.beginPath();
      ctx.moveTo(cx - 4, 28);
      ctx.lineTo(cx, 41);
      ctx.lineTo(cx + 4, 28);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "#fef08a";
      ctx.beginPath();
      ctx.moveTo(cx - 2, 28);
      ctx.lineTo(cx, 36);
      ctx.lineTo(cx + 2, 28);
      ctx.closePath();
      ctx.fill();

      // Fins
      ctx.fillStyle = "#dc2626";
      ctx.fillRect(cx - 7, 22, 14, 6);
      // Missile body
      ctx.fillStyle = "#f8fafc";
      traceRoundedRect(ctx, cx - 4, 6, 8, 22, 3);
      ctx.fill();
      // Warhead cone
      ctx.fillStyle = "#ef4444";
      ctx.beginPath();
      ctx.moveTo(cx - 4, 9);
      ctx.lineTo(cx, 1);
      ctx.lineTo(cx + 4, 9);
      ctx.closePath();
      ctx.fill();
    });
  }

  if (kind === "enemy_shot") {
    return getOrCreateSprite("proj:enemy_shot", 18, 18, (ctx) => {
      ctx.fillStyle = "#f97316";
      ctx.beginPath();
      ctx.arc(9, 9, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#fef08a";
      ctx.beginPath();
      ctx.arc(9, 9, 3.5, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  // Twin MG tracer bolt
  return getOrCreateSprite("proj:mg", 10, 24, (ctx) => {
    ctx.fillStyle = "rgba(250, 204, 21, 0.35)";
    traceRoundedRect(ctx, 1, 1, 8, 22, 4);
    ctx.fill();
    ctx.fillStyle = "#fef08a";
    traceRoundedRect(ctx, 3, 2, 4, 18, 2);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(4, 3, 2, 8);
  });
}
