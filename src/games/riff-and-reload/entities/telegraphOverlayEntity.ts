import {
  Actor,
  BoundingBox,
  Color,
  vec,
  type ExcaliburGraphicsContext,
  type Vector,
  type World,
} from "excalibur";
import { EnemyComponent } from "../components/enemyComponent.ts";
import { PlayerComponent } from "../components/playerComponent.ts";
import { isLiveActor } from "../components/poolableComponent.ts";
import { StageHazardComponent } from "../components/stageHazardComponent.ts";
import {
  ARENA_HEIGHT,
  ARENA_MARGIN,
  ARENA_WIDTH,
  COOP_REVIVE_DURATION_SEC,
  COOP_REVIVE_RADIUS,
} from "../config.ts";

const LASER_TELEGRAPH_WINDOW_SEC = 0.35;
const LASER_LENGTH = 290;
const CHARGE_LANE_LENGTH = 230;
const MAX_LASER_SEGMENTS = 48;
const MAX_CHARGE_LANES = 12;
const MAX_HAZARDS = 24;
const MAX_REVIVE_RINGS = 2;
const REVIVE_ARC_SEGMENTS = 24;

const COLOR_LASER_GLOW = Color.fromRGB(244, 63, 94, 0.32);
const COLOR_LASER_CORE = Color.fromRGB(254, 205, 211, 0.85);
const COLOR_CHARGE_LANE = Color.fromRGB(239, 68, 68, 0.24);
const COLOR_CHARGE_LINE = Color.fromRGB(250, 204, 21, 0.85);

const COLOR_HAZARD_WARN_FILL = Color.fromRGB(234, 88, 12, 0.16);
const COLOR_HAZARD_WARN_STROKE = Color.fromRGB(251, 146, 60, 0.9);
const COLOR_HAZARD_FILL_GROW = Color.fromRGB(239, 68, 68, 0.26);
const COLOR_HAZARD_CROSS = Color.fromRGB(254, 240, 138, 0.8);

const COLOR_HAZARD_ACTIVE_OUTER = Color.fromRGB(249, 115, 22, 0.72);
const COLOR_HAZARD_ACTIVE_STROKE = Color.fromRGB(254, 240, 138, 0.95);
const COLOR_HAZARD_ACTIVE_CORE = Color.fromRGB(254, 249, 195, 0.9);

const COLOR_REVIVE_RING_FILL = Color.fromRGB(239, 68, 68, 0.14);
const COLOR_REVIVE_RING_STROKE = Color.fromRGB(250, 204, 21, 0.85);
const COLOR_REVIVE_PROGRESS_FILL = Color.fromRGB(34, 197, 94, 0.24);
const COLOR_REVIVE_PROGRESS_ARC = Color.fromRGB(74, 222, 128, 0.96);

const REVIVE_ARC_COS: readonly number[] = Array.from({ length: REVIVE_ARC_SEGMENTS + 1 }, (_, i) =>
  Math.cos(-Math.PI / 2 + (i / REVIVE_ARC_SEGMENTS) * Math.PI * 2),
);
const REVIVE_ARC_SIN: readonly number[] = Array.from({ length: REVIVE_ARC_SEGMENTS + 1 }, (_, i) =>
  Math.sin(-Math.PI / 2 + (i / REVIVE_ARC_SEGMENTS) * Math.PI * 2),
);

function clampArenaX(x: number): number {
  return Math.max(ARENA_MARGIN, Math.min(ARENA_WIDTH - ARENA_MARGIN, x));
}

function clampArenaY(y: number): number {
  return Math.max(ARENA_MARGIN, Math.min(ARENA_HEIGHT - ARENA_MARGIN, y));
}

export function createTelegraphOverlayEntity(world: World): Actor {
  const overlay = new Actor({
    pos: vec(0, 0),
    z: 10,
  });
  overlay.graphics.localBounds = BoundingBox.fromDimension(ARENA_WIDTH, ARENA_HEIGHT, vec(0, 0));

  const enemyQuery = world.query([EnemyComponent]);
  const hazardQuery = world.query([StageHazardComponent]);
  const playerQuery = world.query([PlayerComponent]);

  // Distinct pre-allocated Vector pools so Excalibur's deferred WebGL flush never aliases endpoints
  const laserStarts: readonly Vector[] = Array.from({ length: MAX_LASER_SEGMENTS }, () =>
    vec(0, 0),
  );
  const laserEnds: readonly Vector[] = Array.from({ length: MAX_LASER_SEGMENTS }, () => vec(0, 0));

  const chargeStarts: readonly Vector[] = Array.from({ length: MAX_CHARGE_LANES }, () => vec(0, 0));
  const chargeEnds: readonly Vector[] = Array.from({ length: MAX_CHARGE_LANES }, () => vec(0, 0));
  const chargeHeadL: readonly Vector[] = Array.from({ length: MAX_CHARGE_LANES }, () => vec(0, 0));
  const chargeHeadR: readonly Vector[] = Array.from({ length: MAX_CHARGE_LANES }, () => vec(0, 0));

  const hazardCenters: readonly Vector[] = Array.from({ length: MAX_HAZARDS }, () => vec(0, 0));
  const hazardCrossA1: readonly Vector[] = Array.from({ length: MAX_HAZARDS }, () => vec(0, 0));
  const hazardCrossA2: readonly Vector[] = Array.from({ length: MAX_HAZARDS }, () => vec(0, 0));
  const hazardCrossB1: readonly Vector[] = Array.from({ length: MAX_HAZARDS }, () => vec(0, 0));
  const hazardCrossB2: readonly Vector[] = Array.from({ length: MAX_HAZARDS }, () => vec(0, 0));

  const reviveCenters: readonly Vector[] = Array.from({ length: MAX_REVIVE_RINGS }, () =>
    vec(0, 0),
  );
  const reviveArcPoints: readonly Vector[] = Array.from(
    { length: MAX_REVIVE_RINGS * (REVIVE_ARC_SEGMENTS + 1) },
    () => vec(0, 0),
  );

  overlay.graphics.onPostDraw = (ctx: ExcaliburGraphicsContext): void => {
    // 0. Co-op Downed Teammate Revive Zones
    let reviveIdx = 0;
    for (const entity of playerQuery.entities) {
      if (reviveIdx >= MAX_REVIVE_RINGS) {
        break;
      }
      if (!isLiveActor(entity)) {
        continue;
      }
      const playerComp = entity.get(PlayerComponent);
      if (!playerComp.isDowned) {
        continue;
      }
      const center = reviveCenters[reviveIdx];
      if (!center) {
        continue;
      }
      center.setTo(entity.pos.x, entity.pos.y);
      const ratio = Math.max(
        0,
        Math.min(1, playerComp.reviveProgressSec / COOP_REVIVE_DURATION_SEC),
      );
      ctx.drawCircle(
        center,
        COOP_REVIVE_RADIUS,
        ratio > 0 ? COLOR_REVIVE_PROGRESS_FILL : COLOR_REVIVE_RING_FILL,
        COLOR_REVIVE_RING_STROKE,
        2.5,
      );
      if (ratio > 0) {
        ctx.drawCircle(center, Math.max(8, COOP_REVIVE_RADIUS * ratio), COLOR_REVIVE_PROGRESS_FILL);
        const litSegments = Math.max(1, Math.round(ratio * REVIVE_ARC_SEGMENTS));
        const baseOffset = reviveIdx * (REVIVE_ARC_SEGMENTS + 1);
        for (let i = 0; i <= litSegments; i += 1) {
          const pt = reviveArcPoints[baseOffset + i];
          if (!pt) continue;
          const c = REVIVE_ARC_COS[i] ?? 0;
          const s = REVIVE_ARC_SIN[i] ?? -1;
          pt.setTo(center.x + c * COOP_REVIVE_RADIUS, center.y + s * COOP_REVIVE_RADIUS);
        }
        for (let i = 0; i < litSegments; i += 1) {
          const p0 = reviveArcPoints[baseOffset + i];
          const p1 = reviveArcPoints[baseOffset + i + 1];
          if (p0 && p1) {
            ctx.drawLine(p0, p1, COLOR_REVIVE_PROGRESS_ARC, 5);
          }
        }
      }
      reviveIdx += 1;
    }

    // 1. Stage Hazards (Flame Vents & Boss Mortar Strikes)
    let hazardIdx = 0;
    for (const entity of hazardQuery.entities) {
      if (hazardIdx >= MAX_HAZARDS) {
        break;
      }
      if (!isLiveActor(entity)) {
        continue;
      }
      const comp = entity.get(StageHazardComponent);
      const center = hazardCenters[hazardIdx];
      if (!center) {
        continue;
      }
      center.setTo(entity.pos.x, entity.pos.y);

      if (comp.phase === "telegraph") {
        const progress = comp.progress;
        ctx.drawCircle(center, comp.radius, COLOR_HAZARD_WARN_FILL, COLOR_HAZARD_WARN_STROKE, 2.5);
        const innerRadius = Math.max(4, comp.radius * (0.14 + progress * 0.86));
        ctx.drawCircle(center, innerRadius, COLOR_HAZARD_FILL_GROW);

        if (comp.kind === "mortar") {
          const crossHalf = Math.max(8, comp.radius * 0.22);
          const a1 = hazardCrossA1[hazardIdx];
          const a2 = hazardCrossA2[hazardIdx];
          const b1 = hazardCrossB1[hazardIdx];
          const b2 = hazardCrossB2[hazardIdx];
          if (a1 && a2 && b1 && b2) {
            a1.setTo(center.x - crossHalf, center.y - crossHalf);
            a2.setTo(center.x + crossHalf, center.y + crossHalf);
            b1.setTo(center.x - crossHalf, center.y + crossHalf);
            b2.setTo(center.x + crossHalf, center.y - crossHalf);
            ctx.drawLine(a1, a2, COLOR_HAZARD_CROSS, 2);
            ctx.drawLine(b1, b2, COLOR_HAZARD_CROSS, 2);
          }
        }
      } else {
        const fade = Math.max(0.05, 1 - comp.progress);
        ctx.save();
        ctx.opacity = fade;
        const burstRadius = comp.radius * (0.9 + (1 - comp.progress) * 0.14);
        ctx.drawCircle(
          center,
          burstRadius,
          COLOR_HAZARD_ACTIVE_OUTER,
          COLOR_HAZARD_ACTIVE_STROKE,
          4,
        );
        ctx.drawCircle(center, burstRadius * 0.56, COLOR_HAZARD_ACTIVE_CORE);
        ctx.restore();
      }
      hazardIdx += 1;
    }

    // 2. Enemy Attack Telegraphs (Laser Sights & Charge Lanes)
    let laserIdx = 0;
    let chargeIdx = 0;
    for (const entity of enemyQuery.entities) {
      if (!isLiveActor(entity)) {
        continue;
      }
      const actor = entity;
      const ai = actor.get(EnemyComponent);

      // Shooter & Spreader crimson laser sight before firing
      if (
        (ai.archetype === "shooter" || ai.archetype === "spreader") &&
        ai.fireCooldownSec > 0 &&
        ai.fireTimerSec > 0 &&
        ai.fireTimerSec <= LASER_TELEGRAPH_WINDOW_SEC
      ) {
        const urgency = 1 - ai.fireTimerSec / LASER_TELEGRAPH_WINDOW_SEC;
        const offsets = ai.archetype === "spreader" ? [-0.26, 0, 0.26] : [0];
        ctx.save();
        ctx.opacity = 0.35 + urgency * 0.65;
        for (const offset of offsets) {
          if (laserIdx >= MAX_LASER_SEGMENTS) {
            break;
          }
          const start = laserStarts[laserIdx];
          const end = laserEnds[laserIdx];
          if (!start || !end) {
            break;
          }
          const angle = actor.rotation + offset;
          const cos = Math.cos(angle);
          const sin = Math.sin(angle);
          start.setTo(actor.pos.x + cos * (ai.radius + 4), actor.pos.y + sin * (ai.radius + 4));
          end.setTo(
            clampArenaX(actor.pos.x + cos * LASER_LENGTH),
            clampArenaY(actor.pos.y + sin * LASER_LENGTH),
          );
          ctx.drawLine(start, end, COLOR_LASER_GLOW, 4.5);
          ctx.drawLine(start, end, COLOR_LASER_CORE, 1.5);
          laserIdx += 1;
        }
        ctx.restore();
      }

      // Brute & Boss telegraphed charge-lane arrow
      if (ai.chargeState === "windup" && chargeIdx < MAX_CHARGE_LANES) {
        const start = chargeStarts[chargeIdx];
        const end = chargeEnds[chargeIdx];
        const headL = chargeHeadL[chargeIdx];
        const headR = chargeHeadR[chargeIdx];
        if (start && end && headL && headR) {
          const cos = Math.cos(ai.chargeAngle);
          const sin = Math.sin(ai.chargeAngle);
          start.setTo(actor.pos.x + cos * ai.radius, actor.pos.y + sin * ai.radius);
          const endX = clampArenaX(actor.pos.x + cos * CHARGE_LANE_LENGTH);
          const endY = clampArenaY(actor.pos.y + sin * CHARGE_LANE_LENGTH);
          end.setTo(endX, endY);
          headL.setTo(
            endX - Math.cos(ai.chargeAngle - 0.52) * 20,
            endY - Math.sin(ai.chargeAngle - 0.52) * 20,
          );
          headR.setTo(
            endX - Math.cos(ai.chargeAngle + 0.52) * 20,
            endY - Math.sin(ai.chargeAngle + 0.52) * 20,
          );
          ctx.drawLine(start, end, COLOR_CHARGE_LANE, ai.radius * 1.15);
          ctx.drawLine(start, end, COLOR_CHARGE_LINE, 3);
          ctx.drawLine(end, headL, COLOR_CHARGE_LINE, 3.5);
          ctx.drawLine(end, headR, COLOR_CHARGE_LINE, 3.5);
          chargeIdx += 1;
        }
      }
    }
  };

  return overlay;
}
