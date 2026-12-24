import { Actor, CollisionType, vec, type Graphic } from "excalibur";
import { optimizeStaticActor } from "../../../shared/poolable.ts";
import { createCrispCanvas } from "../../../shared/ui.ts";
import { ArenaPropComponent } from "../components/arenaPropComponent.ts";
import { AMP_PILLAR_HALF_SIZE, PYRO_BARREL_RADIUS } from "../config.ts";

let cachedAmpPillarGraphics: {
  readonly normal: Graphic;
  readonly overcharged: Graphic;
} | null = null;
let cachedPyroBarrelGraphics: { readonly normal: Graphic; readonly flash: Graphic } | null = null;

export function clearArenaPropGraphicCache(): void {
  cachedAmpPillarGraphics = null;
  cachedPyroBarrelGraphics = null;
}

function buildAmpPillarGraphic(overcharged: boolean): Graphic {
  const size = AMP_PILLAR_HALF_SIZE * 2;
  const pad = 4;
  const canvasSize = size + pad * 2;
  const c = canvasSize / 2;
  const coneOffsets: readonly (readonly [number, number])[] = [
    [-10, -10],
    [10, -10],
    [-10, 10],
    [10, 10],
  ];

  return createCrispCanvas({
    width: canvasSize,
    height: canvasSize,
    cache: true,
    draw: (ctx: CanvasRenderingContext2D) => {
      ctx.fillStyle = "#18181b";
      ctx.fillRect(pad, pad, size, size);
      ctx.lineWidth = overcharged ? 3.5 : 3;
      ctx.strokeStyle = overcharged ? "#67e8f9" : "#52525b";
      ctx.strokeRect(pad, pad, size, size);

      ctx.lineWidth = overcharged ? 2.2 : 1.5;
      ctx.strokeStyle = overcharged ? "#22d3ee" : "#991b1b";
      ctx.strokeRect(pad + 4, pad + 4, size - 8, size - 8);

      for (const [ox, oy] of coneOffsets) {
        const cx = c + ox;
        const cy = c + oy;
        ctx.beginPath();
        ctx.arc(cx, cy, 7.5, 0, Math.PI * 2);
        ctx.fillStyle = "#27272a";
        ctx.fill();
        ctx.lineWidth = overcharged ? 1.8 : 1.2;
        ctx.strokeStyle = overcharged ? "#38bdf8" : "#71717a";
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(cx, cy, 2.8, 0, Math.PI * 2);
        ctx.fillStyle = overcharged ? "#ecfeff" : "#09090b";
        ctx.fill();
      }
    },
  });
}

function getAmpPillarGraphics(): {
  readonly normal: Graphic;
  readonly overcharged: Graphic;
} {
  if (!cachedAmpPillarGraphics) {
    cachedAmpPillarGraphics = {
      normal: buildAmpPillarGraphic(false),
      overcharged: buildAmpPillarGraphic(true),
    };
  }
  return cachedAmpPillarGraphics;
}

function getPyroBarrelGraphics(): { readonly normal: Graphic; readonly flash: Graphic } {
  if (cachedPyroBarrelGraphics) {
    return cachedPyroBarrelGraphics;
  }
  const r = PYRO_BARREL_RADIUS;
  const canvasSize = Math.ceil(r * 2 + 8);
  const c = canvasSize / 2;

  const normal = createCrispCanvas({
    width: canvasSize,
    height: canvasSize,
    cache: true,
    draw: (ctx: CanvasRenderingContext2D) => {
      ctx.beginPath();
      ctx.arc(c, c, r, 0, Math.PI * 2);
      ctx.fillStyle = "#ea580c";
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = "#fde047";
      ctx.stroke();

      ctx.fillStyle = "#18181b";
      ctx.fillRect(c - r * 0.75, c - 3, r * 1.5, 6);

      ctx.beginPath();
      ctx.arc(c, c, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = "#fef08a";
      ctx.fill();
    },
  });

  const flash = createCrispCanvas({
    width: canvasSize,
    height: canvasSize,
    cache: true,
    draw: (ctx: CanvasRenderingContext2D) => {
      ctx.beginPath();
      ctx.arc(c, c, r + 1, 0, Math.PI * 2);
      ctx.fillStyle = "#ffffff";
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = "#fde047";
      ctx.stroke();
    },
  });

  cachedPyroBarrelGraphics = { normal, flash };
  return cachedPyroBarrelGraphics;
}

export function createAmpPillarEntity(x: number, y: number): Actor {
  const size = AMP_PILLAR_HALF_SIZE * 2;
  const pillar = new Actor({
    pos: vec(x, y),
    width: size,
    height: size,
    z: 12,
    collisionType: CollisionType.PreventCollision,
  });
  optimizeStaticActor(pillar, { forceOnScreen: true });

  const graphics = getAmpPillarGraphics();
  pillar.graphics.add("default", graphics.normal);
  pillar.graphics.add("overcharged", graphics.overcharged);
  pillar.graphics.use("default");
  pillar.addComponent(new ArenaPropComponent("pillar"));
  return pillar;
}

export function createPyroBarrelEntity(x: number, y: number): Actor {
  const r = PYRO_BARREL_RADIUS;
  const barrel = new Actor({
    pos: vec(x, y),
    width: r * 2,
    height: r * 2,
    z: 12,
    collisionType: CollisionType.PreventCollision,
  });
  optimizeStaticActor(barrel, { forceOnScreen: true });

  const graphics = getPyroBarrelGraphics();
  barrel.graphics.add("default", graphics.normal);
  barrel.graphics.add("flash", graphics.flash);
  barrel.graphics.use("default");

  barrel.addComponent(new ArenaPropComponent("barrel"));
  return barrel;
}
