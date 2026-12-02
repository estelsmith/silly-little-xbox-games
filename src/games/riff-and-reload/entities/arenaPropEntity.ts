import { Actor, Circle, Color, GraphicsGroup, Rectangle, vec } from "excalibur";
import { ArenaPropComponent } from "../components/arenaPropComponent.ts";
import { AMP_PILLAR_HALF_SIZE, PYRO_BARREL_RADIUS } from "../config.ts";

const COLOR_AMP_BODY = Color.fromHex("#18181b");
const COLOR_AMP_STROKE = Color.fromHex("#52525b");
const COLOR_AMP_TRIM = Color.fromHex("#991b1b");
const COLOR_SPEAKER_CONE = Color.fromHex("#27272a");
const COLOR_SPEAKER_RIM = Color.fromHex("#71717a");
const COLOR_SPEAKER_CAP = Color.fromHex("#09090b");

const COLOR_BARREL_BODY = Color.fromHex("#ea580c");
const COLOR_BARREL_STROKE = Color.fromHex("#fde047");
const COLOR_BARREL_BAND = Color.fromHex("#18181b");
const COLOR_BARREL_CORE = Color.fromHex("#fef08a");

let cachedAmpPillarGraphic: GraphicsGroup | null = null;
let cachedPyroBarrelGraphics: { readonly normal: GraphicsGroup; readonly flash: Circle } | null =
  null;

function getAmpPillarGraphic(): GraphicsGroup {
  if (cachedAmpPillarGraphic) {
    return cachedAmpPillarGraphic;
  }
  const size = AMP_PILLAR_HALF_SIZE * 2;
  const body = new Rectangle({
    width: size,
    height: size,
    color: COLOR_AMP_BODY,
    strokeColor: COLOR_AMP_STROKE,
    lineWidth: 3,
  });

  const trim = new Rectangle({
    width: size - 8,
    height: size - 8,
    color: Color.Transparent,
    strokeColor: COLOR_AMP_TRIM,
    lineWidth: 1.5,
  });

  const coneOffsets = [vec(-10, -10), vec(10, -10), vec(-10, 10), vec(10, 10)];

  const members: { graphic: Rectangle | Circle; offset: ReturnType<typeof vec> }[] = [
    { graphic: body, offset: vec(-size / 2, -size / 2) },
    { graphic: trim, offset: vec(-(size - 8) / 2, -(size - 8) / 2) },
  ];

  for (const offset of coneOffsets) {
    const cone = new Circle({
      radius: 7.5,
      color: COLOR_SPEAKER_CONE,
      strokeColor: COLOR_SPEAKER_RIM,
      lineWidth: 1.2,
    });
    const cap = new Circle({
      radius: 2.8,
      color: COLOR_SPEAKER_CAP,
    });
    members.push({
      graphic: cone,
      offset: vec(offset.x - cone.width / 2, offset.y - cone.height / 2),
    });
    members.push({
      graphic: cap,
      offset: vec(offset.x - cap.width / 2, offset.y - cap.height / 2),
    });
  }

  cachedAmpPillarGraphic = new GraphicsGroup({
    useAnchor: false,
    members,
  });
  return cachedAmpPillarGraphic;
}

function getPyroBarrelGraphics(): { readonly normal: GraphicsGroup; readonly flash: Circle } {
  if (cachedPyroBarrelGraphics) {
    return cachedPyroBarrelGraphics;
  }
  const r = PYRO_BARREL_RADIUS;
  const base = new Circle({
    radius: r,
    color: COLOR_BARREL_BODY,
    strokeColor: COLOR_BARREL_STROKE,
    lineWidth: 2.5,
  });
  const hazardStripe = new Rectangle({
    width: r * 1.5,
    height: 6,
    color: COLOR_BARREL_BAND,
  });
  const fuseCore = new Circle({
    radius: 4.5,
    color: COLOR_BARREL_CORE,
  });

  const normal = new GraphicsGroup({
    useAnchor: false,
    members: [
      { graphic: base, offset: vec(-base.width / 2, -base.height / 2) },
      { graphic: hazardStripe, offset: vec(-hazardStripe.width / 2, -hazardStripe.height / 2) },
      { graphic: fuseCore, offset: vec(-fuseCore.width / 2, -fuseCore.height / 2) },
    ],
  });

  const flash = new Circle({
    radius: r + 1,
    color: Color.White,
    strokeColor: COLOR_BARREL_STROKE,
    lineWidth: 2.5,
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
  });

  pillar.graphics.use(getAmpPillarGraphic());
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
  });

  const graphics = getPyroBarrelGraphics();
  barrel.graphics.add("default", graphics.normal);
  barrel.graphics.add("flash", graphics.flash);
  barrel.graphics.use("default");

  barrel.addComponent(new ArenaPropComponent("barrel"));
  return barrel;
}
