import {
  Actor,
  BoundingBox,
  Circle,
  CollisionType,
  Color,
  Polygon,
  vec,
  type ExcaliburGraphicsContext,
  type Vector,
} from "excalibur";
import type { PlayerSlot } from "../components/playerComponent.ts";
import { VfxComponent } from "../components/vfxComponent.ts";
import { ARENA_HEIGHT, ARENA_WIDTH, PLAYER_RADIUS } from "../config.ts";

const UNIT_RING_RADIUS = 64;
const UNIT_SCORCH_RADIUS = 40;

const COLOR_GHOST = Color.fromRGB(74, 222, 128, 0.55);
const COLOR_GHOST_STROKE = Color.fromHex("#86efac");
const COLOR_GHOST_P2 = Color.fromRGB(56, 189, 248, 0.55);
const COLOR_GHOST_P2_STROKE = Color.fromHex("#7dd3fc");
const COLOR_SCORCH_OUTER = Color.fromRGB(10, 6, 8, 0.65);
const COLOR_SCORCH_RING = Color.fromRGB(68, 30, 18, 0.45);
const COLOR_BEAM_CORE = Color.fromHex("#ffffff");

const shockwaveGraphicCache = new Map<string, Circle>();
const muzzleFlashGraphicCache = new Map<string, Polygon>();
const beamColorCache = new Map<string, Color>();
let sharedDashGhostGraphic: Circle | null = null;
let sharedDashGhostGraphicP2: Circle | null = null;
let sharedScorchGraphic: Circle | null = null;

export function clearVfxGraphicCache(): void {
  shockwaveGraphicCache.clear();
  muzzleFlashGraphicCache.clear();
  beamColorCache.clear();
  sharedDashGhostGraphic = null;
  sharedDashGhostGraphicP2 = null;
  sharedScorchGraphic = null;
}

function getShockwaveGraphic(colorHex: string, lineWidth: number): Circle {
  const key = `${colorHex}|${String(lineWidth)}`;
  let graphic = shockwaveGraphicCache.get(key);
  if (!graphic) {
    graphic = new Circle({
      radius: UNIT_RING_RADIUS,
      color: Color.Transparent,
      strokeColor: Color.fromHex(colorHex),
      lineWidth,
    });
    shockwaveGraphicCache.set(key, graphic);
  }
  return graphic;
}

function getMuzzleFlashGraphic(colorHex: string, wideCone: boolean): Polygon {
  const key = `${colorHex}|${wideCone ? "wide" : "std"}`;
  let graphic = muzzleFlashGraphicCache.get(key);
  if (!graphic) {
    graphic = new Polygon({
      points: wideCone
        ? [
            vec(0, -13),
            vec(24, -10),
            vec(16, -3),
            vec(28, 0),
            vec(16, 3),
            vec(24, 10),
            vec(0, 13),
            vec(5, 0),
          ]
        : [vec(0, -6), vec(18, 0), vec(0, 6), vec(4, 0)],
      color: Color.fromHex(colorHex),
    });
    muzzleFlashGraphicCache.set(key, graphic);
  }
  return graphic;
}

function getBeamColor(colorHex: string): Color {
  let color = beamColorCache.get(colorHex);
  if (!color) {
    color = Color.fromHex(colorHex);
    beamColorCache.set(colorHex, color);
  }
  return color;
}

function getDashGhostGraphic(playerSlot: PlayerSlot = 0): Circle {
  if (playerSlot === 1) {
    if (!sharedDashGhostGraphicP2) {
      sharedDashGhostGraphicP2 = new Circle({
        radius: PLAYER_RADIUS * 0.95,
        color: COLOR_GHOST_P2,
        strokeColor: COLOR_GHOST_P2_STROKE,
        lineWidth: 2,
      });
    }
    return sharedDashGhostGraphicP2;
  }
  if (!sharedDashGhostGraphic) {
    sharedDashGhostGraphic = new Circle({
      radius: PLAYER_RADIUS * 0.95,
      color: COLOR_GHOST,
      strokeColor: COLOR_GHOST_STROKE,
      lineWidth: 2,
    });
  }
  return sharedDashGhostGraphic;
}

function getScorchGraphic(): Circle {
  if (!sharedScorchGraphic) {
    sharedScorchGraphic = new Circle({
      radius: UNIT_SCORCH_RADIUS,
      color: COLOR_SCORCH_OUTER,
      strokeColor: COLOR_SCORCH_RING,
      lineWidth: 4,
    });
  }
  return sharedScorchGraphic;
}

export function configureShockwaveRingEntity(
  ring: Actor,
  x: number,
  y: number,
  maxRadius: number,
  colorHex: string,
  lifetimeSec = 0.28,
  lineWidth = 4,
): void {
  const scaleFactor = Math.max(0.25, maxRadius / UNIT_RING_RADIUS);
  const startScale = 0.15 * scaleFactor;
  ring.pos.setTo(x, y);
  ring.vel.setTo(0, 0);
  ring.rotation = 0;
  ring.scale.setTo(startScale, startScale);
  ring.z = 24;
  ring.graphics.opacity = 0.95;
  ring.graphics.isVisible = true;
  const normalizedLine = Math.max(1.5, Math.round((lineWidth / scaleFactor) * 2) / 2);
  const nextGraphic = getShockwaveGraphic(colorHex, normalizedLine);
  if (ring.graphics.current !== nextGraphic) {
    ring.graphics.use(nextGraphic);
  }
  ring.get(VfxComponent).reset({
    kind: "ring",
    lifetimeSec,
    startScale,
    endScale: scaleFactor,
    startOpacity: 0.95,
  });
}

export function createShockwaveRingEntity(
  x: number,
  y: number,
  maxRadius: number,
  colorHex: string,
  lifetimeSec = 0.28,
  lineWidth = 4,
): Actor {
  const ring = new Actor({
    pos: vec(x, y),
    z: 24,
    collisionType: CollisionType.PreventCollision,
  });
  ring.addComponent(new VfxComponent({ kind: "ring", lifetimeSec }));
  configureShockwaveRingEntity(ring, x, y, maxRadius, colorHex, lifetimeSec, lineWidth);
  return ring;
}

export function configureMuzzleFlashEntity(
  flash: Actor,
  x: number,
  y: number,
  angle: number,
  colorHex = "#fef08a",
  scale = 1,
  wideCone = false,
): void {
  flash.pos.setTo(x, y);
  flash.vel.setTo(0, 0);
  flash.rotation = angle;
  flash.scale.setTo(scale, scale);
  flash.z = 22;
  flash.graphics.opacity = 0.95;
  flash.graphics.isVisible = true;
  const nextGraphic = getMuzzleFlashGraphic(colorHex, wideCone);
  if (flash.graphics.current !== nextGraphic) {
    flash.graphics.use(nextGraphic);
  }
  flash.get(VfxComponent).reset({
    kind: "flash",
    lifetimeSec: wideCone ? 0.075 : 0.055,
    startScale: scale,
    endScale: scale * 0.4,
    startOpacity: 0.95,
  });
}

export function createMuzzleFlashEntity(
  x: number,
  y: number,
  angle: number,
  colorHex = "#fef08a",
  scale = 1,
  wideCone = false,
): Actor {
  const flash = new Actor({
    pos: vec(x, y),
    z: 22,
    collisionType: CollisionType.PreventCollision,
  });
  flash.addComponent(new VfxComponent({ kind: "flash", lifetimeSec: wideCone ? 0.075 : 0.055 }));
  configureMuzzleFlashEntity(flash, x, y, angle, colorHex, scale, wideCone);
  return flash;
}

export interface BeamTrailRenderState {
  readonly start: Vector;
  readonly end: Vector;
  outerColor: Color;
  width: number;
}

export function createPooledBeamTrailEntity(): {
  readonly actor: Actor;
  readonly state: BeamTrailRenderState;
} {
  const beam = new Actor({
    pos: vec(0, 0),
    z: 23,
    collisionType: CollisionType.PreventCollision,
  });
  beam.graphics.localBounds = BoundingBox.fromDimension(ARENA_WIDTH, ARENA_HEIGHT, vec(0, 0));

  const vfx = new VfxComponent({
    kind: "beam",
    lifetimeSec: 0.14,
    startScale: 1,
    endScale: 1,
    startOpacity: 1,
  });
  beam.addComponent(vfx);

  const state: BeamTrailRenderState = {
    start: vec(0, 0),
    end: vec(0, 0),
    outerColor: getBeamColor("#f43f5e"),
    width: 8,
  };

  beam.graphics.onPostDraw = (ctx: ExcaliburGraphicsContext): void => {
    const ratio = Math.max(0, Math.min(1, vfx.remainingSec / vfx.totalSec));
    if (ratio <= 0.01) {
      return;
    }
    ctx.save();
    ctx.opacity = ratio * 0.92;
    ctx.drawLine(
      state.start,
      state.end,
      state.outerColor,
      Math.max(2, state.width * (0.45 + ratio * 0.55)),
    );
    ctx.opacity = ratio;
    ctx.drawLine(
      state.start,
      state.end,
      COLOR_BEAM_CORE,
      Math.max(1.2, state.width * 0.36 * ratio),
    );
    ctx.restore();
  };

  return { actor: beam, state };
}

export function configureBeamTrailEntity(
  beam: Actor,
  state: BeamTrailRenderState,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  colorHex: string,
  width = 8,
  lifetimeSec = 0.14,
): void {
  beam.pos.setTo(0, 0);
  beam.vel.setTo(0, 0);
  beam.scale.setTo(1, 1);
  beam.graphics.opacity = 1;
  beam.graphics.isVisible = true;
  state.start.setTo(x1, y1);
  state.end.setTo(x2, y2);
  state.outerColor = getBeamColor(colorHex);
  state.width = width;
  beam.get(VfxComponent).reset({
    kind: "beam",
    lifetimeSec,
    startScale: 1,
    endScale: 1,
    startOpacity: 1,
  });
}

export function createBeamTrailEntity(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  colorHex: string,
  width = 8,
  lifetimeSec = 0.14,
): Actor {
  const { actor, state } = createPooledBeamTrailEntity();
  configureBeamTrailEntity(actor, state, x1, y1, x2, y2, colorHex, width, lifetimeSec);
  return actor;
}

export function configureDashGhostEntity(
  ghost: Actor,
  x: number,
  y: number,
  rotation: number,
  playerSlot: PlayerSlot = 0,
): void {
  ghost.pos.setTo(x, y);
  ghost.vel.setTo(0, 0);
  ghost.rotation = rotation;
  ghost.scale.setTo(1, 1);
  ghost.z = 19;
  ghost.graphics.opacity = 0.65;
  ghost.graphics.isVisible = true;
  const nextGraphic = getDashGhostGraphic(playerSlot);
  if (ghost.graphics.current !== nextGraphic) {
    ghost.graphics.use(nextGraphic);
  }
  ghost.get(VfxComponent).reset({
    kind: "ghost",
    lifetimeSec: 0.22,
    startScale: 1,
    endScale: 0.55,
    startOpacity: 0.65,
  });
}

export function createDashGhostEntity(
  x: number,
  y: number,
  rotation: number,
  playerSlot: PlayerSlot = 0,
): Actor {
  const ghost = new Actor({
    pos: vec(x, y),
    z: 19,
    collisionType: CollisionType.PreventCollision,
  });
  ghost.addComponent(new VfxComponent({ kind: "ghost", lifetimeSec: 0.22 }));
  configureDashGhostEntity(ghost, x, y, rotation, playerSlot);
  return ghost;
}

export function configureScorchMarkEntity(scorch: Actor, x: number, y: number, radius = 36): void {
  const scale = Math.max(0.25, radius / UNIT_SCORCH_RADIUS);
  scorch.pos.setTo(x, y);
  scorch.vel.setTo(0, 0);
  scorch.rotation = 0;
  scorch.scale.setTo(scale, scale);
  scorch.z = 2;
  scorch.graphics.opacity = 0.72;
  scorch.graphics.isVisible = true;
  const nextGraphic = getScorchGraphic();
  if (scorch.graphics.current !== nextGraphic) {
    scorch.graphics.use(nextGraphic);
  }
  scorch.get(VfxComponent).reset({
    kind: "scorch",
    lifetimeSec: 16,
    startScale: scale,
    endScale: scale,
    startOpacity: 0.72,
  });
}

export function createScorchMarkEntity(x: number, y: number, radius = 36): Actor {
  const scorch = new Actor({
    pos: vec(x, y),
    z: 2,
    collisionType: CollisionType.PreventCollision,
  });
  scorch.addComponent(new VfxComponent({ kind: "scorch", lifetimeSec: 16 }));
  configureScorchMarkEntity(scorch, x, y, radius);
  return scorch;
}
