import {
  Actor,
  BoundingBox,
  Circle,
  Color,
  Polygon,
  vec,
  type ExcaliburGraphicsContext,
} from "excalibur";
import { VfxComponent } from "../components/vfxComponent.ts";
import { ARENA_HEIGHT, ARENA_WIDTH, PLAYER_RADIUS } from "../config.ts";

const UNIT_RING_RADIUS = 64;
const UNIT_SCORCH_RADIUS = 40;

const COLOR_GHOST = Color.fromRGB(74, 222, 128, 0.55);
const COLOR_GHOST_STROKE = Color.fromHex("#86efac");
const COLOR_SCORCH_OUTER = Color.fromRGB(10, 6, 8, 0.65);
const COLOR_SCORCH_RING = Color.fromRGB(68, 30, 18, 0.45);
const COLOR_BEAM_CORE = Color.fromHex("#ffffff");

const shockwaveGraphicCache = new Map<string, Circle>();
const muzzleFlashGraphicCache = new Map<string, Polygon>();
const beamColorCache = new Map<string, Color>();
let sharedDashGhostGraphic: Circle | null = null;
let sharedScorchGraphic: Circle | null = null;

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

function getDashGhostGraphic(): Circle {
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

export function createShockwaveRingEntity(
  x: number,
  y: number,
  maxRadius: number,
  colorHex: string,
  lifetimeSec = 0.28,
  lineWidth = 4,
): Actor {
  const scaleFactor = Math.max(0.25, maxRadius / UNIT_RING_RADIUS);
  const startScale = 0.15 * scaleFactor;
  const ring = new Actor({
    pos: vec(x, y),
    scale: vec(startScale, startScale),
    z: 24,
  });
  // Scale stroke proportionally down for compact unit-radius texture
  const normalizedLine = Math.max(1.5, Math.round((lineWidth / scaleFactor) * 2) / 2);
  ring.graphics.use(getShockwaveGraphic(colorHex, normalizedLine));
  ring.addComponent(
    new VfxComponent({
      kind: "ring",
      lifetimeSec,
      startScale,
      endScale: scaleFactor,
      startOpacity: 0.95,
    }),
  );
  return ring;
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
    rotation: angle,
    scale: vec(scale, scale),
    z: 22,
  });
  flash.graphics.use(getMuzzleFlashGraphic(colorHex, wideCone));
  flash.addComponent(
    new VfxComponent({
      kind: "flash",
      lifetimeSec: wideCone ? 0.075 : 0.055,
      startScale: scale,
      endScale: scale * 0.4,
      startOpacity: 0.95,
    }),
  );
  return flash;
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
  const beam = new Actor({
    pos: vec(0, 0),
    z: 23,
  });
  beam.graphics.localBounds = BoundingBox.fromDimension(ARENA_WIDTH, ARENA_HEIGHT, vec(0, 0));

  const vfx = new VfxComponent({
    kind: "beam",
    lifetimeSec,
    startScale: 1,
    endScale: 1,
    startOpacity: 1,
  });
  beam.addComponent(vfx);

  // Distinct per-entity Vectors so deferred WebGL flush never aliases endpoints
  const start = vec(x1, y1);
  const end = vec(x2, y2);
  const outerColor = getBeamColor(colorHex);

  beam.graphics.onPostDraw = (ctx: ExcaliburGraphicsContext): void => {
    const ratio = Math.max(0, Math.min(1, vfx.remainingSec / vfx.totalSec));
    if (ratio <= 0.01) {
      return;
    }
    ctx.save();
    ctx.opacity = ratio * 0.92;
    ctx.drawLine(start, end, outerColor, Math.max(2, width * (0.45 + ratio * 0.55)));
    ctx.opacity = ratio;
    ctx.drawLine(start, end, COLOR_BEAM_CORE, Math.max(1.2, width * 0.36 * ratio));
    ctx.restore();
  };

  return beam;
}

export function createDashGhostEntity(x: number, y: number, rotation: number): Actor {
  const ghost = new Actor({
    pos: vec(x, y),
    rotation,
    z: 19,
  });
  ghost.graphics.use(getDashGhostGraphic());
  ghost.addComponent(
    new VfxComponent({
      kind: "ghost",
      lifetimeSec: 0.22,
      startScale: 1,
      endScale: 0.55,
      startOpacity: 0.65,
    }),
  );
  return ghost;
}

export function createScorchMarkEntity(x: number, y: number, radius = 36): Actor {
  const scale = Math.max(0.25, radius / UNIT_SCORCH_RADIUS);
  const scorch = new Actor({
    pos: vec(x, y),
    scale: vec(scale, scale),
    z: 2,
  });
  scorch.graphics.use(getScorchGraphic());
  scorch.addComponent(
    new VfxComponent({
      kind: "scorch",
      lifetimeSec: 16,
      startScale: scale,
      endScale: scale,
      startOpacity: 0.72,
    }),
  );
  return scorch;
}
