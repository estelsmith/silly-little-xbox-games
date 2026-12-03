import { Actor, BaseAlign, Color, Label, TextAlign, vec, type Font } from "excalibur";
import { createUiFont } from "../../../shared/ui.ts";
import { FloatingTextComponent } from "../components/floatingTextComponent.ts";
import { ARENA_MARGIN, ARENA_WIDTH, type WeaponId } from "../config.ts";
import {
  getWeaponIconGraphic,
  WEAPON_ICON_HEIGHT,
  WEAPON_ICON_WIDTH,
} from "../scene/weaponHudIcons.ts";

const floatingFontCache = new Map<string, Font>();
const WEAPON_BANNER_ICON_SCALE = 0.62;
const WEAPON_BANNER_ICON_GAP = 10;

function getFloatingFont(
  colorHex: string,
  size: number,
  textAlign: TextAlign = TextAlign.Center,
): Font {
  const key = `${colorHex}|${String(size)}|${textAlign}`;
  let cached = floatingFontCache.get(key);
  if (!cached) {
    cached = createUiFont({
      size,
      bold: true,
      color: Color.fromHex(colorHex),
      textAlign,
      baseAlign: BaseAlign.Middle,
    });
    floatingFontCache.set(key, cached);
  }
  return cached;
}

export function createFloatingTextEntity(
  x: number,
  y: number,
  text: string,
  colorHex = "#fde047",
  size = 18,
  lifetimeSec = 0.8,
): Label {
  const label = new Label({
    text,
    pos: vec(x, y),
    z: 45,
    font: getFloatingFont(colorHex, size),
  });
  label.addComponent(new FloatingTextComponent(lifetimeSec, 48));
  return label;
}

export function createWeaponFloatingTextEntity(
  x: number,
  y: number,
  weaponId: WeaponId,
  text: string,
  colorHex = "#fde047",
  size = 20,
  lifetimeSec = 1.4,
): Label {
  const scaledIconW = WEAPON_ICON_WIDTH * WEAPON_BANNER_ICON_SCALE;
  const approxTextW = text.length * size * 0.58;
  const totalW = scaledIconW + WEAPON_BANNER_ICON_GAP + approxTextW;

  const minLeftEdge = ARENA_MARGIN + 8;
  const maxLeftEdge = Math.max(minLeftEdge, ARENA_WIDTH - ARENA_MARGIN - 8 - totalW);
  const leftEdge = Math.max(minLeftEdge, Math.min(maxLeftEdge, x - totalW / 2));
  const labelX = leftEdge + scaledIconW + WEAPON_BANNER_ICON_GAP;

  const label = new Label({
    text,
    pos: vec(labelX, y),
    z: 45,
    font: getFloatingFont(colorHex, size, TextAlign.Left),
  });
  label.addComponent(new FloatingTextComponent(lifetimeSec, 48));

  const iconActor = new Actor({
    name: `weapon-announcement-icon-${weaponId}`,
    pos: vec(-(scaledIconW / 2 + WEAPON_BANNER_ICON_GAP), 0),
    width: WEAPON_ICON_WIDTH,
    height: WEAPON_ICON_HEIGHT,
    scale: vec(WEAPON_BANNER_ICON_SCALE, WEAPON_BANNER_ICON_SCALE),
    z: 1,
  });
  iconActor.graphics.use(getWeaponIconGraphic(weaponId, "normal"));
  label.addChild(iconActor);

  return label;
}
