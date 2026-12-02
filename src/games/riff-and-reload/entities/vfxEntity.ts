import { Actor, Circle, Color, Polygon, vec } from "excalibur";
import { VfxComponent } from "../components/vfxComponent.ts";
import { PLAYER_RADIUS } from "../config.ts";

const UNIT_RING_RADIUS = 64;
const UNIT_SCORCH_RADIUS = 40;

const COLOR_GHOST = Color.fromRGB(74, 222, 128, 0.55);
const COLOR_GHOST_STROKE = Color.fromHex("#86efac");
const COLOR_SCORCH_OUTER = Color.fromRGB(10, 6, 8, 0.65);
const COLOR_SCORCH_RING = Color.fromRGB(68, 30, 18, 0.45);

const shockwaveGraphicCache = new Map<string, Circle>();
const muzzleFlashGraphicCache = new Map<string, Polygon>();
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

function getMuzzleFlashGraphic(colorHex: string): Polygon {
  let graphic = muzzleFlashGraphicCache.get(colorHex);
  if (!graphic) {
    graphic = new Polygon({
      points: [vec(0, -6), vec(18, 0), vec(0, 6), vec(4, 0)],
      color: Color.fromHex(colorHex),
    });
    muzzleFlashGraphicCache.set(colorHex, graphic);
  }
  return graphic;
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
): Actor {
  const flash = new Actor({
    pos: vec(x, y),
    rotation: angle,
    scale: vec(scale, scale),
    z: 22,
  });
  flash.graphics.use(getMuzzleFlashGraphic(colorHex));
  flash.addComponent(
    new VfxComponent({
      kind: "flash",
      lifetimeSec: 0.055,
      startScale: scale,
      endScale: scale * 0.4,
      startOpacity: 0.95,
    }),
  );
  return flash;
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
