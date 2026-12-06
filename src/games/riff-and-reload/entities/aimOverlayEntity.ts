import {
  Actor,
  BoundingBox,
  CollisionType,
  Color,
  vec,
  type ExcaliburGraphicsContext,
  type Vector,
} from "excalibur";
import { HealthComponent } from "../components/healthComponent.ts";
import { PlayerComponent } from "../components/playerComponent.ts";
import { WeaponComponent } from "../components/weaponComponent.ts";
import { ARENA_HEIGHT, ARENA_WIDTH, PLAYER_RADIUS } from "../config.ts";
import type { MatchState } from "../state/matchState.ts";

const SIGHT_LINE_SEGMENTS = 16;
const SIGHT_LINE_MAX_ALPHA = 0.32;
const RETICLE_RING_SEGMENTS = 20;
const RECOIL_PALETTE_STEPS = 16;

const COLOR_RELOAD_BG = Color.fromRGB(15, 23, 42, 0.9);
const COLOR_RELOAD_SWEET = Color.fromRGB(250, 204, 21, 0.9);
const COLOR_RELOAD_JAM = Color.fromRGB(239, 68, 68, 0.9);
const COLOR_RELOAD_NEEDLE = Color.fromHex("#ffffff");
const COLOR_DASH_BG = Color.fromRGB(15, 23, 42, 0.75);
const COLOR_DASH_READY = Color.fromRGB(74, 222, 128, 0.85);
const COLOR_DASH_CHARGING = Color.fromRGB(148, 163, 184, 0.7);
const COLOR_OVERDRIVE_AURA = Color.fromRGB(244, 63, 94, 0.42);
const COLOR_BEAT_RING = Color.fromRGB(103, 232, 249, 0.65);

const SIGHT_LINE_COLORS: readonly (Color | null)[] = Array.from(
  { length: SIGHT_LINE_SEGMENTS },
  (_, i) => {
    const tMid = (i + 0.5) / SIGHT_LINE_SEGMENTS;
    const fade = 1 - tMid;
    const alpha = SIGHT_LINE_MAX_ALPHA * fade * fade;
    return alpha > 0.005 ? Color.fromRGB(220, 252, 231, alpha) : null;
  },
);

const P2_SIGHT_LINE_COLORS: readonly (Color | null)[] = Array.from(
  { length: SIGHT_LINE_SEGMENTS },
  (_, i) => {
    const tMid = (i + 0.5) / SIGHT_LINE_SEGMENTS;
    const fade = 1 - tMid;
    const alpha = SIGHT_LINE_MAX_ALPHA * fade * fade;
    return alpha > 0.005 ? Color.fromRGB(186, 230, 253, alpha) : null;
  },
);

const RECOIL_TICK_COLORS: readonly Color[] = Array.from(
  { length: RECOIL_PALETTE_STEPS + 1 },
  (_, i) => {
    const t = i / RECOIL_PALETTE_STEPS;
    return Color.fromRGB(
      Math.round(220 + t * 35),
      Math.round(252 - t * 42),
      Math.round(231 - t * 165),
      0.92,
    );
  },
);

const P1_COOP_RECOIL_TICK_COLORS: readonly Color[] = Array.from(
  { length: RECOIL_PALETTE_STEPS + 1 },
  (_, i) => {
    const t = i / RECOIL_PALETTE_STEPS;
    return Color.fromRGB(
      Math.round(74 + t * 180),
      Math.round(222 - t * 12),
      Math.round(128 - t * 62),
      0.95,
    );
  },
);

const P1_COOP_RECOIL_RING_COLORS: readonly Color[] = Array.from(
  { length: RECOIL_PALETTE_STEPS + 1 },
  (_, i) => {
    const t = i / RECOIL_PALETTE_STEPS;
    return Color.fromRGB(
      Math.round(74 + t * 180),
      Math.round(222 - t * 12),
      Math.round(128 - t * 62),
      0.42 + t * 0.25,
    );
  },
);

const P2_RECOIL_TICK_COLORS: readonly Color[] = Array.from(
  { length: RECOIL_PALETTE_STEPS + 1 },
  (_, i) => {
    const t = i / RECOIL_PALETTE_STEPS;
    return Color.fromRGB(
      Math.round(125 + t * 130),
      Math.round(211 - t * 15),
      Math.round(252 - t * 120),
      0.92,
    );
  },
);

const RECOIL_RING_COLORS: readonly Color[] = Array.from(
  { length: RECOIL_PALETTE_STEPS + 1 },
  (_, i) => {
    const t = i / RECOIL_PALETTE_STEPS;
    return Color.fromRGB(
      Math.round(220 + t * 35),
      Math.round(252 - t * 42),
      Math.round(231 - t * 165),
      0.35 + t * 0.25,
    );
  },
);

const P2_RECOIL_RING_COLORS: readonly Color[] = Array.from(
  { length: RECOIL_PALETTE_STEPS + 1 },
  (_, i) => {
    const t = i / RECOIL_PALETTE_STEPS;
    return Color.fromRGB(
      Math.round(125 + t * 130),
      Math.round(211 - t * 15),
      Math.round(252 - t * 120),
      0.35 + t * 0.25,
    );
  },
);

const RETICLE_COS: readonly number[] = Array.from({ length: RETICLE_RING_SEGMENTS }, (_, i) =>
  Math.cos((i / RETICLE_RING_SEGMENTS) * Math.PI * 2),
);
const RETICLE_SIN: readonly number[] = Array.from({ length: RETICLE_RING_SEGMENTS }, (_, i) =>
  Math.sin((i / RETICLE_RING_SEGMENTS) * Math.PI * 2),
);

export function createAimOverlayEntity(player: Actor, state: MatchState): Actor {
  // Positioned at world origin so onPostDraw coordinates map 1:1 to arena world coordinates
  const overlay = new Actor({
    pos: vec(0, 0),
    z: 35,
    collisionType: CollisionType.PreventCollision,
  });
  overlay.graphics.localBounds = BoundingBox.fromDimension(ARENA_WIDTH, ARENA_HEIGHT, vec(0, 0));
  const isP2 = player.has(PlayerComponent) && player.get(PlayerComponent).slot === 1;
  const sightPalette = isP2 ? P2_SIGHT_LINE_COLORS : SIGHT_LINE_COLORS;
  const tickPalette = isP2 ? P2_RECOIL_TICK_COLORS : RECOIL_TICK_COLORS;
  const ringPalette = isP2 ? P2_RECOIL_RING_COLORS : RECOIL_RING_COLORS;

  // Excalibur's WebGL context queues drawLine/drawCircle Vector arguments by reference
  // until end-of-frame flush(), so every queued draw call must own a distinct Vector.
  const sightPoints: readonly Vector[] = Array.from({ length: SIGHT_LINE_SEGMENTS + 1 }, () =>
    vec(0, 0),
  );
  const reticlePoints: readonly Vector[] = Array.from({ length: RETICLE_RING_SEGMENTS }, () =>
    vec(0, 0),
  );
  const tickLeft0 = vec(0, 0);
  const tickLeft1 = vec(0, 0);
  const tickRight0 = vec(0, 0);
  const tickRight1 = vec(0, 0);
  const tickTop0 = vec(0, 0);
  const tickTop1 = vec(0, 0);
  const tickBottom0 = vec(0, 0);
  const tickBottom1 = vec(0, 0);
  const pipPos = vec(0, 0);
  const barBg0 = vec(0, 0);
  const barBg1 = vec(0, 0);
  const barSweet0 = vec(0, 0);
  const barSweet1 = vec(0, 0);
  const barNeedle0 = vec(0, 0);
  const barNeedle1 = vec(0, 0);
  const dashBg0 = vec(0, 0);
  const dashBg1 = vec(0, 0);
  const dashFill0 = vec(0, 0);
  const dashFill1 = vec(0, 0);

  overlay.graphics.onPostDraw = (ctx: ExcaliburGraphicsContext): void => {
    if (
      state.isLobby ||
      state.isPaused ||
      state.isGameOver ||
      state.isChoosingPerk ||
      player.isKilled
    ) {
      return;
    }

    const health = player.get(HealthComponent);
    const playerComp = player.has(PlayerComponent) ? player.get(PlayerComponent) : null;
    if (health.isDead || playerComp?.isDowned) {
      return;
    }

    const weapon = player.get(WeaponComponent);
    const tx = weapon.aimTargetX;
    const ty = weapon.aimTargetY;

    // 0. Overdrive aura around player when shredding
    if (state.isOverdrive) {
      ctx.drawCircle(player.pos, PLAYER_RADIUS + 11, COLOR_OVERDRIVE_AURA);
    }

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

      for (let i = 0; i <= SIGHT_LINE_SEGMENTS; i += 1) {
        const pt = sightPoints[i];
        if (pt) {
          const t = i / SIGHT_LINE_SEGMENTS;
          pt.setTo(startX + spanX * t, startY + spanY * t);
        }
      }

      for (let i = 0; i < SIGHT_LINE_SEGMENTS; i += 1) {
        const segmentColor = sightPalette[i];
        const p0 = sightPoints[i];
        const p1 = sightPoints[i + 1];
        if (!segmentColor || !p0 || !p1) {
          continue;
        }
        ctx.drawLine(p0, p1, segmentColor, 1.75);
      }
    }

    // 2. Gun-sight reticle that expands with recoil bloom + pulses subtly on the beat
    const recoil = Math.max(0, Math.min(1, weapon.recoil));
    const beatPulse = Math.max(0, 1 - Math.min(state.beatPhase, 1 - state.beatPhase) * 6);
    const innerGap = 6 + recoil * 14;
    const tickLength = 7 + recoil * 3;
    const ringRadius = innerGap + 2 + beatPulse * 2;

    const activeTickPalette = isP2
      ? P2_RECOIL_TICK_COLORS
      : state.playerCount === 2
        ? P1_COOP_RECOIL_TICK_COLORS
        : tickPalette;
    const activeRingPalette = isP2
      ? P2_RECOIL_RING_COLORS
      : state.playerCount === 2
        ? P1_COOP_RECOIL_RING_COLORS
        : ringPalette;

    const paletteIndex = Math.round(recoil * RECOIL_PALETTE_STEPS);
    const tickColor = activeTickPalette[paletteIndex] ?? COLOR_RELOAD_NEEDLE;
    const ringColor =
      beatPulse > 0.55 ? COLOR_BEAT_RING : (activeRingPalette[paletteIndex] ?? COLOR_RELOAD_NEEDLE);

    // Subtle expanding outer ring
    const ringWidth = beatPulse > 0.55 ? 1.8 : 1.25;
    for (let i = 0; i < RETICLE_RING_SEGMENTS; i += 1) {
      const pt = reticlePoints[i];
      if (pt) {
        const c = RETICLE_COS[i] ?? 1;
        const s = RETICLE_SIN[i] ?? 0;
        pt.setTo(tx + c * ringRadius, ty + s * ringRadius);
      }
    }
    for (let i = 0; i < RETICLE_RING_SEGMENTS; i += 1) {
      const p0 = reticlePoints[i];
      const p1 = reticlePoints[(i + 1) % RETICLE_RING_SEGMENTS];
      if (p0 && p1) {
        ctx.drawLine(p0, p1, ringColor, ringWidth);
      }
    }

    // 4 crosshair ticks
    tickLeft0.setTo(tx - innerGap - tickLength, ty);
    tickLeft1.setTo(tx - innerGap, ty);
    ctx.drawLine(tickLeft0, tickLeft1, tickColor, 2);

    tickRight0.setTo(tx + innerGap, ty);
    tickRight1.setTo(tx + innerGap + tickLength, ty);
    ctx.drawLine(tickRight0, tickRight1, tickColor, 2);

    tickTop0.setTo(tx, ty - innerGap - tickLength);
    tickTop1.setTo(tx, ty - innerGap);
    ctx.drawLine(tickTop0, tickTop1, tickColor, 2);

    tickBottom0.setTo(tx, ty + innerGap);
    tickBottom1.setTo(tx, ty + innerGap + tickLength);
    ctx.drawLine(tickBottom0, tickBottom1, tickColor, 2);

    // Center pip
    pipPos.setTo(tx, ty);
    ctx.drawCircle(pipPos, 1.8, tickColor);

    // 3. Active "Power-Chord" Reload Bar directly below player when reloading
    if (weapon.isReloading) {
      const barW = 58;
      const barY = player.pos.y + PLAYER_RADIUS + 14;
      const barLeft = player.pos.x - barW / 2;
      const sweetLeft = barLeft + barW * weapon.reloadSweetStart;
      const sweetRight = barLeft + barW * weapon.reloadSweetEnd;
      const needleX = barLeft + barW * weapon.reloadProgress;

      barBg0.setTo(barLeft, barY);
      barBg1.setTo(barLeft + barW, barY);
      ctx.drawLine(barBg0, barBg1, COLOR_RELOAD_BG, 7);

      barSweet0.setTo(sweetLeft, barY);
      barSweet1.setTo(sweetRight, barY);
      ctx.drawLine(
        barSweet0,
        barSweet1,
        weapon.reloadJammed ? COLOR_RELOAD_JAM : COLOR_RELOAD_SWEET,
        7,
      );

      barNeedle0.setTo(needleX, barY - 6);
      barNeedle1.setTo(needleX, barY + 6);
      ctx.drawLine(barNeedle0, barNeedle1, COLOR_RELOAD_NEEDLE, 2.5);
    } else if (weapon.dashCooldownSec > 0) {
      // Compact dash recharge bar under player while on cooldown
      const barW = 36;
      const barY = player.pos.y + PLAYER_RADIUS + 12;
      const barLeft = player.pos.x - barW / 2;
      dashBg0.setTo(barLeft, barY);
      dashBg1.setTo(barLeft + barW, barY);
      ctx.drawLine(dashBg0, dashBg1, COLOR_DASH_BG, 4);

      dashFill0.setTo(barLeft, barY);
      dashFill1.setTo(barLeft + barW * weapon.dashReadyRatio, barY);
      ctx.drawLine(
        dashFill0,
        dashFill1,
        weapon.dashReadyRatio >= 1 ? COLOR_DASH_READY : COLOR_DASH_CHARGING,
        4,
      );
    }
  };

  return overlay;
}
