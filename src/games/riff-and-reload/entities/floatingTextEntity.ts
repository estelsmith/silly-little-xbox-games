import { Actor, BaseAlign, Color, Label, TextAlign, vec, type Font, type Graphic } from "excalibur";
import { createUiFont } from "../../../shared/ui.ts";
import { FloatingTextComponent } from "../components/floatingTextComponent.ts";
import { ARENA_MARGIN, ARENA_WIDTH, type WeaponId } from "../config.ts";
import { getPerkIconGraphic } from "../scene/perkIcons.ts";
import {
  getWeaponIconGraphic,
  WEAPON_ICON_HEIGHT,
  WEAPON_ICON_WIDTH,
} from "../scene/weaponHudIcons.ts";
import type { EncorePerkId } from "../state/perks.ts";

const floatingFontCache = new Map<string, Font>();
const WEAPON_BANNER_ICON_SCALE = 0.62;
const WEAPON_SWAP_ICON_SCALE = 0.5;
const PERK_BANNER_ICON_SIZE = 32;
const BANNER_ICON_GAP = 10;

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

export function configureFloatingTextEntity(
  label: Label,
  x: number,
  y: number,
  text: string,
  colorHex = "#fde047",
  size = 18,
  lifetimeSec = 0.8,
): void {
  label.pos.setTo(x, y);
  label.vel.setTo(0, 0);
  label.text = text;
  label.font = getFloatingFont(colorHex, size);
  label.graphics.opacity = 1;
  label.graphics.isVisible = true;
  label.get(FloatingTextComponent).reset(lifetimeSec, 48);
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

function createIconFloatingTextEntity(options: {
  readonly x: number;
  readonly y: number;
  readonly text: string;
  readonly colorHex: string;
  readonly size: number;
  readonly lifetimeSec: number;
  readonly iconName: string;
  readonly iconGraphic: Graphic;
  readonly iconWidth: number;
  readonly iconHeight: number;
  readonly iconScale: number;
}): Label {
  const scaledIconW = options.iconWidth * options.iconScale;
  const approxTextW = options.text.length * options.size * 0.58;
  const totalW = scaledIconW + BANNER_ICON_GAP + approxTextW;

  const minLeftEdge = ARENA_MARGIN + 8;
  const maxLeftEdge = Math.max(minLeftEdge, ARENA_WIDTH - ARENA_MARGIN - 8 - totalW);
  const leftEdge = Math.max(minLeftEdge, Math.min(maxLeftEdge, options.x - totalW / 2));
  const labelX = leftEdge + scaledIconW + BANNER_ICON_GAP;

  const label = new Label({
    text: options.text,
    pos: vec(labelX, options.y),
    z: 45,
    font: getFloatingFont(options.colorHex, options.size, TextAlign.Left),
  });
  label.addComponent(new FloatingTextComponent(options.lifetimeSec, 48));

  const iconActor = new Actor({
    name: options.iconName,
    pos: vec(-(scaledIconW / 2 + BANNER_ICON_GAP), 0),
    width: options.iconWidth,
    height: options.iconHeight,
    scale: vec(options.iconScale, options.iconScale),
    z: 1,
  });
  iconActor.graphics.use(options.iconGraphic);
  label.addChild(iconActor);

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
  return createIconFloatingTextEntity({
    x,
    y,
    text,
    colorHex,
    size,
    lifetimeSec,
    iconName: `weapon-announcement-icon-${weaponId}`,
    iconGraphic: getWeaponIconGraphic(weaponId, "normal"),
    iconWidth: WEAPON_ICON_WIDTH,
    iconHeight: WEAPON_ICON_HEIGHT,
    iconScale: size < 19 ? WEAPON_SWAP_ICON_SCALE : WEAPON_BANNER_ICON_SCALE,
  });
}

export function createPerkFloatingTextEntity(
  x: number,
  y: number,
  perkId: EncorePerkId,
  text: string,
  colorHex = "#fde047",
  size = 22,
  lifetimeSec = 1.2,
): Label {
  return createIconFloatingTextEntity({
    x,
    y,
    text,
    colorHex,
    size,
    lifetimeSec,
    iconName: `perk-announcement-icon-${perkId}`,
    iconGraphic: getPerkIconGraphic(perkId, PERK_BANNER_ICON_SIZE),
    iconWidth: PERK_BANNER_ICON_SIZE,
    iconHeight: PERK_BANNER_ICON_SIZE,
    iconScale: 1,
  });
}
