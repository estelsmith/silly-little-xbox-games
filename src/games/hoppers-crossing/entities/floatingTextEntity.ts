import { BaseAlign, CollisionType, Color, Label, TextAlign, vec } from "excalibur";
import { createUiFont } from "../../../shared/ui.ts";
import { VfxComponent } from "../components/vfxComponent.ts";
import { FLOATING_TEXT_SPEED_Y } from "../config.ts";

export const VFX_PARK_X = -10_000;
export const VFX_PARK_Y = -10_000;

const fontCache = new Map<string, ReturnType<typeof createUiFont>>();

function getFloatingFont(size: number, colorHex: string): ReturnType<typeof createUiFont> {
  const key = `${String(size)}:${colorHex}`;
  let font = fontCache.get(key);
  if (!font) {
    font = createUiFont({
      size,
      bold: true,
      color: Color.fromHex(colorHex),
      textAlign: TextAlign.Center,
      baseAlign: BaseAlign.Middle,
    });
    fontCache.set(key, font);
  }
  return font;
}

export function clearFloatingTextFontCache(): void {
  fontCache.clear();
}

export function createFloatingTextEntity(
  x: number,
  y: number,
  text: string,
  colorHex = "#fde047",
  size = 20,
  lifetimeSec = 0.95,
): Label {
  const label = new Label({
    name: "hoppers-floating-text",
    text,
    pos: vec(x, y),
    z: 34,
    collisionType: CollisionType.PreventCollision,
    font: getFloatingFont(size, colorHex),
  });
  label.addComponent(new VfxComponent(lifetimeSec, { pooled: false, active: true }));
  return label;
}

export function createPooledFloatingTextEntity(): Label {
  const label = new Label({
    name: "hoppers-floating-text",
    text: "",
    pos: vec(VFX_PARK_X, VFX_PARK_Y),
    z: 34,
    collisionType: CollisionType.PreventCollision,
    font: getFloatingFont(20, "#fde047"),
  });
  label.graphics.isVisible = false;
  label.addComponent(new VfxComponent(0.95, { pooled: true, active: false }));
  return label;
}

export function configureFloatingTextEntity(
  label: Label,
  x: number,
  y: number,
  text: string,
  colorHex = "#fde047",
  size = 20,
  lifetimeSec = 0.95,
  spawnOrder = 0,
): void {
  label.pos.setTo(x, y);
  label.text = text;
  label.font = getFloatingFont(size, colorHex);
  label.graphics.opacity = 1;
  label.graphics.isVisible = true;
  label.get(VfxComponent).reconfigure(lifetimeSec, FLOATING_TEXT_SPEED_Y, spawnOrder);
}
