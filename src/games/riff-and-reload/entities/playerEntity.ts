import { Actor, CollisionType, PointerComponent, vec, type Graphic } from "excalibur";
import type { InputBinding } from "../../../shared/input.ts";
import { createCrispCanvas } from "../../../shared/ui.ts";
import { HealthComponent } from "../components/healthComponent.ts";
import { PlayerComponent, type PlayerSlot } from "../components/playerComponent.ts";
import { WeaponComponent } from "../components/weaponComponent.ts";
import {
  ALL_WEAPON_IDS,
  ARENA_HEIGHT,
  ARENA_WIDTH,
  PLAYER_MAX_HP,
  PLAYER_PALETTES,
  PLAYER_RADIUS,
  type WeaponId,
} from "../config.ts";

const COLOR_DARK = "#0f172a";
const COLOR_STEEL = "#cbd5e1";
const COLOR_GUNMETAL = "#475569";
const COLOR_WOOD = "#b45309";
const COLOR_PISTOL_ACCENT = "#fde047";
const COLOR_SHOTGUN_ACCENT = "#fb923c";
const COLOR_SMG_ACCENT = "#38bdf8";
const COLOR_RIFLE_ACCENT = "#4ade80";
const COLOR_RAIL_CORE = "#f43f5e";
const COLOR_RAIL_GLOW = "#fecdd3";
const COLOR_DOWNED_FILL = "#450a0a";
const COLOR_DOWNED_STROKE = "#f87171";
const COLOR_DOWNED_CROSS = "#fde047";

const playerWeaponGraphicCache = new Map<string, Graphic>();
const playerDownedGraphicCache = new Map<PlayerSlot, Graphic>();

export function clearPlayerGraphicCache(): void {
  playerWeaponGraphicCache.clear();
  playerDownedGraphicCache.clear();
}

function drawOutlinedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  fill: string,
  stroke?: string,
  lineWidth = 1,
): void {
  ctx.fillStyle = fill;
  ctx.fillRect(x, y, w, h);
  if (stroke) {
    ctx.lineWidth = lineWidth;
    ctx.strokeStyle = stroke;
    ctx.strokeRect(x, y, w, h);
  }
}

function buildPlayerWeaponGraphic(slot: PlayerSlot, weaponId: WeaponId): Graphic {
  const key = `${String(slot)}:${weaponId}`;
  const cached = playerWeaponGraphicCache.get(key);
  if (cached) {
    return cached;
  }

  const palette = PLAYER_PALETTES[slot];
  const halfW = PLAYER_RADIUS + 30;
  const halfH = PLAYER_RADIUS + 6;
  const graphic = createCrispCanvas({
    width: halfW * 2,
    height: halfH * 2,
    cache: true,
    draw: (ctx: CanvasRenderingContext2D) => {
      const cx = halfW;
      const cy = halfH;

      ctx.beginPath();
      ctx.arc(cx, cy, PLAYER_RADIUS, 0, Math.PI * 2);
      ctx.fillStyle = palette.fillHex;
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = palette.strokeHex;
      ctx.stroke();

      if (weaponId === "pistol") {
        drawOutlinedRect(ctx, cx + PLAYER_RADIUS - 3, cy - 3, 13, 6, COLOR_STEEL, COLOR_DARK, 1.4);
        drawOutlinedRect(ctx, cx + PLAYER_RADIUS + 8, cy - 2, 3, 4, COLOR_PISTOL_ACCENT);
      } else if (weaponId === "shotgun") {
        drawOutlinedRect(ctx, cx + PLAYER_RADIUS - 6, cy - 4, 8, 8, COLOR_WOOD, COLOR_DARK, 1.2);
        drawOutlinedRect(
          ctx,
          cx + PLAYER_RADIUS - 1,
          cy - 5.5,
          15,
          4.5,
          COLOR_STEEL,
          COLOR_DARK,
          1.2,
        );
        drawOutlinedRect(
          ctx,
          cx + PLAYER_RADIUS - 1,
          cy + 1,
          15,
          4.5,
          COLOR_STEEL,
          COLOR_DARK,
          1.2,
        );
        drawOutlinedRect(ctx, cx + PLAYER_RADIUS + 9, cy - 5.5, 3.5, 11, COLOR_SHOTGUN_ACCENT);
      } else if (weaponId === "smg") {
        drawOutlinedRect(
          ctx,
          cx + PLAYER_RADIUS + 1,
          cy + 1,
          5,
          10,
          COLOR_SMG_ACCENT,
          COLOR_DARK,
          1.2,
        );
        drawOutlinedRect(
          ctx,
          cx + PLAYER_RADIUS - 3,
          cy - 3.5,
          14,
          7,
          COLOR_GUNMETAL,
          COLOR_DARK,
          1.4,
        );
        drawOutlinedRect(ctx, cx + PLAYER_RADIUS + 10, cy - 2, 7, 4, COLOR_STEEL);
      } else if (weaponId === "assault_rifle") {
        drawOutlinedRect(
          ctx,
          cx + PLAYER_RADIUS + 10,
          cy - 1.75,
          10,
          3.5,
          COLOR_STEEL,
          COLOR_DARK,
          1.1,
        );
        drawOutlinedRect(
          ctx,
          cx + PLAYER_RADIUS - 4,
          cy - 3.25,
          16,
          6.5,
          COLOR_GUNMETAL,
          COLOR_DARK,
          1.4,
        );
        drawOutlinedRect(ctx, cx + PLAYER_RADIUS, cy - 1.25, 9, 2.5, COLOR_RIFLE_ACCENT);
      } else {
        drawOutlinedRect(
          ctx,
          cx + PLAYER_RADIUS - 5,
          cy - 5.5,
          10,
          11,
          COLOR_GUNMETAL,
          COLOR_DARK,
          1.4,
        );
        drawOutlinedRect(ctx, cx + PLAYER_RADIUS + 1, cy - 1.6, 20, 3.2, COLOR_RAIL_CORE);
        drawOutlinedRect(
          ctx,
          cx + PLAYER_RADIUS + 1,
          cy - 5.5,
          22,
          3.5,
          COLOR_STEEL,
          COLOR_DARK,
          1.1,
        );
        drawOutlinedRect(
          ctx,
          cx + PLAYER_RADIUS + 1,
          cy + 2,
          22,
          3.5,
          COLOR_STEEL,
          COLOR_DARK,
          1.1,
        );
        ctx.beginPath();
        ctx.moveTo(cx + PLAYER_RADIUS + 22, cy - 3);
        ctx.lineTo(cx + PLAYER_RADIUS + 27, cy);
        ctx.lineTo(cx + PLAYER_RADIUS + 22, cy + 3);
        ctx.closePath();
        ctx.fillStyle = COLOR_RAIL_GLOW;
        ctx.fill();
      }
    },
  });

  playerWeaponGraphicCache.set(key, graphic);
  return graphic;
}

function buildDownedGraphic(slot: PlayerSlot): Graphic {
  const cached = playerDownedGraphicCache.get(slot);
  if (cached) {
    return cached;
  }
  const palette = PLAYER_PALETTES[slot];
  const size = (PLAYER_RADIUS + 4) * 2;
  const c = size / 2;
  const graphic = createCrispCanvas({
    width: size,
    height: size,
    cache: true,
    draw: (ctx: CanvasRenderingContext2D) => {
      ctx.beginPath();
      ctx.arc(c, c, PLAYER_RADIUS, 0, Math.PI * 2);
      ctx.fillStyle = COLOR_DOWNED_FILL;
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = COLOR_DOWNED_STROKE;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(c, c, PLAYER_RADIUS - 5, 0, Math.PI * 2);
      ctx.lineWidth = 2;
      ctx.strokeStyle = palette.accentHex;
      ctx.stroke();

      ctx.fillStyle = COLOR_DOWNED_CROSS;
      ctx.fillRect(c - 6, c - 1.75, 12, 3.5);
      ctx.fillRect(c - 1.75, c - 6, 3.5, 12);
    },
  });
  playerDownedGraphicCache.set(slot, graphic);
  return graphic;
}

export interface CreatePlayerOptions {
  readonly slot?: PlayerSlot;
  readonly binding?: InputBinding;
  readonly x?: number;
  readonly y?: number;
}

export function createPlayerEntity(options: CreatePlayerOptions = {}): Actor {
  const slot = options.slot ?? 0;
  const binding: InputBinding = options.binding ?? { kind: "keyboard-mouse" };
  const player = new Actor({
    name: slot === 0 ? "player" : "player-2",
    pos: vec(options.x ?? ARENA_WIDTH / 2, options.y ?? ARENA_HEIGHT / 2),
    z: 20,
    collisionType: CollisionType.PreventCollision,
  });
  player.removeComponent(PointerComponent, true);
  player.graphics.forceOnScreen = true;

  for (const weaponId of ALL_WEAPON_IDS) {
    player.graphics.add(weaponId, buildPlayerWeaponGraphic(slot, weaponId));
  }
  player.graphics.add("downed", buildDownedGraphic(slot));
  player.graphics.use("pistol");

  player.addComponent(new PlayerComponent(slot, binding));
  player.addComponent(new HealthComponent(PLAYER_MAX_HP));
  player.addComponent(new WeaponComponent());

  return player;
}
