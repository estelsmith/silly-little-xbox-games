import { Actor, Circle, Color, Vector, vec } from "excalibur";
import { HitParticleComponent } from "../components/hitParticleComponent.ts";

const particleGraphicCache = new Map<string, Circle>();

function getParticleGraphic(colorHex: string, radius: number): Circle {
  const key = `${colorHex}|${String(radius)}`;
  let graphic = particleGraphicCache.get(key);
  if (!graphic) {
    graphic = new Circle({
      radius,
      color: Color.fromHex(colorHex),
    });
    particleGraphicCache.set(key, graphic);
  }
  return graphic;
}

export function createHitParticleEntity(options: {
  x: number;
  y: number;
  directionAngle: number;
  colorHex: string;
  speed?: number;
  radius?: number;
  lifetimeSec?: number;
}): Actor {
  const spread = (Math.random() - 0.5) * 0.9;
  const speed = (options.speed ?? 260) * (0.65 + Math.random() * 0.7);
  const radius = options.radius ?? 3.5;

  const particle = new Actor({
    pos: vec(options.x, options.y),
    width: radius * 2,
    height: radius * 2,
    vel: Vector.fromAngle(options.directionAngle + spread).scale(speed),
    z: 22,
  });

  particle.graphics.use(getParticleGraphic(options.colorHex, radius));

  particle.addComponent(new HitParticleComponent(options.lifetimeSec ?? 0.28));
  return particle;
}
