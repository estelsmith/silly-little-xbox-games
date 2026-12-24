import {
  Actor,
  BoundingBox,
  CollisionType,
  Color,
  vec,
  type ExcaliburGraphicsContext,
  type Vector,
  type World,
} from "excalibur";
import { isLiveActor, optimizeStaticActor } from "../../../shared/poolable.ts";
import { VecPool } from "../../../shared/vecPool.ts";
import { EnemyComponent } from "../components/enemyComponent.ts";
import { PlayerComponent } from "../components/playerComponent.ts";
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
const SPREADER_LASER_OFFSETS: readonly number[] = [-0.26, 0, 0.26];
const SHOOTER_LASER_OFFSETS: readonly number[] = [0];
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
    collisionType: CollisionType.PreventCollision,
  });
  optimizeStaticActor(overlay, { forceOnScreen: true });
  overlay.graphics.localBounds = BoundingBox.fromDimension(ARENA_WIDTH, ARENA_HEIGHT, vec(0, 0));

  const enemyQuery = world.query([EnemyComponent]);
  const hazardQuery = world.query([StageHazardComponent]);
  const playerQuery = world.query([PlayerComponent]);

  const points = new VecPool(256);
  const reviveArcScratch: Vector[] = [];

  overlay.graphics.onPostDraw = (ctx: ExcaliburGraphicsContext): void => {
    points.reset();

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
      const center = points.next(entity.pos.x, entity.pos.y);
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
        reviveArcScratch.length = 0;
        for (let i = 0; i <= litSegments; i += 1) {
          const c = REVIVE_ARC_COS[i] ?? 0;
          const s = REVIVE_ARC_SIN[i] ?? -1;
          reviveArcScratch.push(
            points.next(center.x + c * COOP_REVIVE_RADIUS, center.y + s * COOP_REVIVE_RADIUS),
          );
        }
        for (let i = 0; i < litSegments; i += 1) {
          const p0 = reviveArcScratch[i];
          const p1 = reviveArcScratch[i + 1];
          if (p0 && p1) {
            ctx.drawLine(p0, p1, COLOR_REVIVE_PROGRESS_ARC, 5);
          }
        }
      }
      reviveIdx += 1;
    }

    // 1. Stage Hazards (Flame Vents & Boss Mortar Strikes)
    let hazardIdx = 0;
    let savedHazardCtx = false;
    for (const entity of hazardQuery.entities) {
      if (hazardIdx >= MAX_HAZARDS) {
        break;
      }
      if (!isLiveActor(entity)) {
        continue;
      }
      const comp = entity.get(StageHazardComponent);
      const center = points.next(entity.pos.x, entity.pos.y);

      if (comp.phase === "telegraph") {
        if (savedHazardCtx) {
          ctx.opacity = 1;
        }
        const progress = comp.progress;
        ctx.drawCircle(center, comp.radius, COLOR_HAZARD_WARN_FILL, COLOR_HAZARD_WARN_STROKE, 2.5);
        const innerRadius = Math.max(4, comp.radius * (0.14 + progress * 0.86));
        ctx.drawCircle(center, innerRadius, COLOR_HAZARD_FILL_GROW);

        if (comp.kind === "mortar") {
          const crossHalf = Math.max(8, comp.radius * 0.22);
          ctx.drawLine(
            points.next(center.x - crossHalf, center.y - crossHalf),
            points.next(center.x + crossHalf, center.y + crossHalf),
            COLOR_HAZARD_CROSS,
            2,
          );
          ctx.drawLine(
            points.next(center.x - crossHalf, center.y + crossHalf),
            points.next(center.x + crossHalf, center.y - crossHalf),
            COLOR_HAZARD_CROSS,
            2,
          );
        }
      } else {
        if (!savedHazardCtx) {
          ctx.save();
          savedHazardCtx = true;
        }
        const fade = Math.max(0.05, 1 - comp.progress);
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
      }
      hazardIdx += 1;
    }
    if (savedHazardCtx) {
      ctx.restore();
    }

    // 2. Enemy Attack Telegraphs (Laser Sights & Charge Lanes)
    let laserIdx = 0;
    let chargeIdx = 0;
    let savedLaserCtx = false;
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
        if (!savedLaserCtx) {
          ctx.save();
          savedLaserCtx = true;
        }
        const urgency = 1 - ai.fireTimerSec / LASER_TELEGRAPH_WINDOW_SEC;
        const offsets =
          ai.archetype === "spreader" ? SPREADER_LASER_OFFSETS : SHOOTER_LASER_OFFSETS;
        ctx.opacity = 0.35 + urgency * 0.65;
        for (const offset of offsets) {
          if (laserIdx >= MAX_LASER_SEGMENTS) {
            break;
          }
          const angle = actor.rotation + offset;
          const cos = Math.cos(angle);
          const sin = Math.sin(angle);
          const start = points.next(
            actor.pos.x + cos * (ai.radius + 4),
            actor.pos.y + sin * (ai.radius + 4),
          );
          const end = points.next(
            clampArenaX(actor.pos.x + cos * LASER_LENGTH),
            clampArenaY(actor.pos.y + sin * LASER_LENGTH),
          );
          ctx.drawLine(start, end, COLOR_LASER_GLOW, 4.5);
          ctx.drawLine(start, end, COLOR_LASER_CORE, 1.5);
          laserIdx += 1;
        }
      }

      // Brute & Boss telegraphed charge-lane arrow
      if (ai.chargeState === "windup" && chargeIdx < MAX_CHARGE_LANES) {
        if (savedLaserCtx) {
          ctx.opacity = 1;
        }
        const cos = Math.cos(ai.chargeAngle);
        const sin = Math.sin(ai.chargeAngle);
        const start = points.next(actor.pos.x + cos * ai.radius, actor.pos.y + sin * ai.radius);
        const endX = clampArenaX(actor.pos.x + cos * CHARGE_LANE_LENGTH);
        const endY = clampArenaY(actor.pos.y + sin * CHARGE_LANE_LENGTH);
        const end = points.next(endX, endY);
        const headL = points.next(
          endX - Math.cos(ai.chargeAngle - 0.52) * 20,
          endY - Math.sin(ai.chargeAngle - 0.52) * 20,
        );
        const headR = points.next(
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
    if (savedLaserCtx) {
      ctx.restore();
    }
  };

  return overlay;
}
