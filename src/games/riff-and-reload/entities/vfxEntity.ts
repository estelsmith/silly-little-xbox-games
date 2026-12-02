import { Actor, Circle, Color, Polygon, vec } from "excalibur";
import { VfxComponent } from "../components/vfxComponent.ts";
import { PLAYER_RADIUS } from "../config.ts";

const COLOR_GHOST = Color.fromRGB(74, 222, 128, 0.55);
const COLOR_SCORCH_OUTER = Color.fromRGB(10, 6, 8, 0.65);
const COLOR_SCORCH_RING = Color.fromRGB(68, 30, 18, 0.45);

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
    scale: vec(0.15, 0.15),
    z: 24,
  });
  ring.graphics.use(
    new Circle({
      radius: maxRadius,
      color: Color.Transparent,
      strokeColor: Color.fromHex(colorHex),
      lineWidth,
    }),
  );
  ring.addComponent(
    new VfxComponent({
      kind: "ring",
      lifetimeSec,
      startScale: 0.15,
      endScale: 1.0,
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
  flash.graphics.use(
    new Polygon({
      points: [vec(0, -6), vec(18, 0), vec(0, 6), vec(4, 0)],
      color: Color.fromHex(colorHex),
    }),
  );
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
  ghost.graphics.use(
    new Circle({
      radius: PLAYER_RADIUS * 0.95,
      color: COLOR_GHOST,
      strokeColor: Color.fromHex("#86efac"),
      lineWidth: 2,
    }),
  );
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
  const scorch = new Actor({
    pos: vec(x, y),
    z: 2,
  });
  scorch.graphics.use(
    new Circle({
      radius,
      color: COLOR_SCORCH_OUTER,
      strokeColor: COLOR_SCORCH_RING,
      lineWidth: 4,
    }),
  );
  scorch.addComponent(
    new VfxComponent({
      kind: "scorch",
      lifetimeSec: 16,
      startScale: 1,
      endScale: 1,
      startOpacity: 0.72,
    }),
  );
  return scorch;
}
