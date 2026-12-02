import { Actor, BoundingBox, Color, vec, type ExcaliburGraphicsContext } from "excalibur";
import { HealthComponent } from "../components/healthComponent.ts";
import { WeaponComponent } from "../components/weaponComponent.ts";
import { ARENA_HEIGHT, ARENA_WIDTH, PLAYER_RADIUS } from "../config.ts";
import type { MatchState } from "../state/matchState.ts";

const SIGHT_LINE_SEGMENTS = 16;
const SIGHT_LINE_MAX_ALPHA = 0.32;
const RETICLE_RING_SEGMENTS = 20;

const SIGHT_LINE_COLORS: readonly (Color | null)[] = Array.from(
  { length: SIGHT_LINE_SEGMENTS },
  (_, i) => {
    const tMid = (i + 0.5) / SIGHT_LINE_SEGMENTS;
    const fade = 1 - tMid;
    const alpha = SIGHT_LINE_MAX_ALPHA * fade * fade;
    return alpha > 0.005 ? Color.fromRGB(220, 252, 231, alpha) : null;
  },
);

export function createAimOverlayEntity(player: Actor, state: MatchState): Actor {
  // Positioned at world origin so onPostDraw coordinates map 1:1 to arena world coordinates
  const overlay = new Actor({
    pos: vec(0, 0),
    z: 35,
  });
  overlay.graphics.localBounds = BoundingBox.fromDimension(ARENA_WIDTH, ARENA_HEIGHT, vec(0, 0));

  overlay.graphics.onPostDraw = (ctx: ExcaliburGraphicsContext): void => {
    if (state.isPaused || state.isGameOver || player.isKilled) {
      return;
    }

    const health = player.get(HealthComponent);
    if (health.isDead) {
      return;
    }

    const weapon = player.get(WeaponComponent);
    const tx = weapon.aimTargetX;
    const ty = weapon.aimTargetY;

    // 1. Faint line of sight from player edge to cursor, fading to 0 opacity near cursor
    const dx = tx - player.pos.x;
    const dy = ty - player.pos.y;
    const dist = Math.hypot(dx, dy);
    const startOffset = PLAYER_RADIUS + 12;

    if (dist > startOffset + 6) {
      const nx = dx / dist;
      const ny = dy / dist;
      const startX = player.pos.x + nx * startOffset;
      const startY = player.pos.y + ny * startOffset;
      const spanX = tx - startX;
      const spanY = ty - startY;

      for (let i = 0; i < SIGHT_LINE_SEGMENTS; i += 1) {
        const segmentColor = SIGHT_LINE_COLORS[i];
        if (!segmentColor) {
          continue;
        }
        const t0 = i / SIGHT_LINE_SEGMENTS;
        const t1 = (i + 1) / SIGHT_LINE_SEGMENTS;
        ctx.drawLine(
          vec(startX + spanX * t0, startY + spanY * t0),
          vec(startX + spanX * t1, startY + spanY * t1),
          segmentColor,
          1.75,
        );
      }
    }

    // 2. Gun-sight reticle that expands with recoil bloom
    const recoil = weapon.recoil;
    const innerGap = 6 + recoil * 14;
    const tickLength = 7 + recoil * 3;
    const ringRadius = innerGap + 2;

    // Subtle shift from crisp mint-white to warm amber as recoil increases
    const r = Math.round(220 + recoil * 35);
    const g = Math.round(252 - recoil * 42);
    const b = Math.round(231 - recoil * 165);
    const tickColor = Color.fromRGB(r, g, b, 0.92);
    const ringColor = Color.fromRGB(r, g, b, 0.35 + recoil * 0.25);

    // Subtle expanding outer ring
    for (let i = 0; i < RETICLE_RING_SEGMENTS; i += 1) {
      const a0 = (i / RETICLE_RING_SEGMENTS) * Math.PI * 2;
      const a1 = ((i + 1) / RETICLE_RING_SEGMENTS) * Math.PI * 2;
      ctx.drawLine(
        vec(tx + Math.cos(a0) * ringRadius, ty + Math.sin(a0) * ringRadius),
        vec(tx + Math.cos(a1) * ringRadius, ty + Math.sin(a1) * ringRadius),
        ringColor,
        1.25,
      );
    }

    // 4 crosshair ticks
    ctx.drawLine(vec(tx - innerGap - tickLength, ty), vec(tx - innerGap, ty), tickColor, 2);
    ctx.drawLine(vec(tx + innerGap, ty), vec(tx + innerGap + tickLength, ty), tickColor, 2);
    ctx.drawLine(vec(tx, ty - innerGap - tickLength), vec(tx, ty - innerGap), tickColor, 2);
    ctx.drawLine(vec(tx, ty + innerGap), vec(tx, ty + innerGap + tickLength), tickColor, 2);

    // Center pip
    ctx.drawCircle(vec(tx, ty), 1.8, tickColor);
  };

  return overlay;
}
