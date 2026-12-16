import { Actor, Circle, Color } from "excalibur";
import { VfxComponent } from "../components/vfxComponent.ts";

const ringCache = new Map<string, Circle>();
const flashCache = new Map<string, Circle>();
let scorchGraphic: Circle | null = null;

export function clearVfxGraphicsCache(): void {
  ringCache.clear();
  flashCache.clear();
  scorchGraphic = null;
}

function getScorchGraphic(): Circle {
  scorchGraphic ??= new Circle({
    radius: 34,
    color: Color.fromRGB(15, 23, 42, 0.72),
  });
  return scorchGraphic;
}

function getRingGraphic(radius: number, colorHex: string, lineWidth: number): Circle {
  const key = `${String(Math.round(radius))}:${colorHex}:${String(lineWidth)}`;
  let graphic = ringCache.get(key);
  if (!graphic) {
    graphic = new Circle({
      radius: Math.max(8, Math.round(radius)),
      color: Color.Transparent,
      strokeColor: Color.fromHex(colorHex),
      lineWidth,
    });
    ringCache.set(key, graphic);
  }
  return graphic;
}

function getFlashGraphic(radius: number, colorHex: string): Circle {
  const key = `${String(Math.round(radius))}:${colorHex}`;
  let graphic = flashCache.get(key);
  if (!graphic) {
    graphic = new Circle({
      radius: Math.max(4, Math.round(radius)),
      color: Color.fromHex(colorHex),
    });
    flashCache.set(key, graphic);
  }
  return graphic;
}

export function configureShockwaveRingEntity(
  actor: Actor,
  x: number,
  y: number,
  maxRadius: number,
  colorHex: string,
  lifetimeSec = 0.34,
  lineWidth = 5,
): void {
  actor.name = "highway-vfx-ring";
  actor.pos.setTo(x, y);
  actor.vel.setTo(0, 0);
  actor.rotation = 0;
  actor.angularVelocity = 0;
  actor.z = 23;
  actor.scale.setTo(0.2, 0.2);
  actor.graphics.opacity = 1;
  actor.graphics.isVisible = true;
  const nextGraphic = getRingGraphic(maxRadius, colorHex, lineWidth);
  if (actor.graphics.current !== nextGraphic) {
    actor.graphics.use(nextGraphic);
  }

  actor.get(VfxComponent).reconfigure({
    kind: "ring",
    lifetimeSec,
    startScale: 0.2,
    endScale: 1.05,
    fadeOut: true,
    scrollWithRoad: false,
  });
}

export function configureFlashEntity(
  actor: Actor,
  x: number,
  y: number,
  radius: number,
  colorHex: string,
  lifetimeSec = 0.09,
): void {
  actor.name = "highway-vfx-flash";
  actor.pos.setTo(x, y);
  actor.vel.setTo(0, 0);
  actor.rotation = 0;
  actor.angularVelocity = 0;
  actor.z = 22;
  actor.scale.setTo(1, 1);
  actor.graphics.opacity = 0.92;
  actor.graphics.isVisible = true;
  const nextGraphic = getFlashGraphic(radius, colorHex);
  if (actor.graphics.current !== nextGraphic) {
    actor.graphics.use(nextGraphic);
  }

  actor.get(VfxComponent).reconfigure({
    kind: "flash",
    lifetimeSec,
    startScale: 1,
    endScale: 0.4,
    fadeOut: true,
    scrollWithRoad: false,
  });
}

export function configureScorchEntity(actor: Actor, x: number, y: number, radius = 34): void {
  actor.name = "highway-vfx-scorch";
  actor.pos.setTo(x, y);
  actor.vel.setTo(0, 0);
  actor.rotation = 0;
  actor.angularVelocity = 0;
  actor.z = 4;
  const s = Math.max(0.5, radius / 34);
  actor.scale.setTo(s, s);
  actor.graphics.opacity = 0.85;
  actor.graphics.isVisible = true;
  const nextGraphic = getScorchGraphic();
  if (actor.graphics.current !== nextGraphic) {
    actor.graphics.use(nextGraphic);
  }

  actor.get(VfxComponent).reconfigure({
    kind: "scorch",
    lifetimeSec: 2.2,
    startScale: s,
    endScale: s,
    fadeOut: true,
    scrollWithRoad: true,
  });
}
