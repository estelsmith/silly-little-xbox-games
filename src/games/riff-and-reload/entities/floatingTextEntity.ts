import { BaseAlign, Color, Label, TextAlign, vec, type Font } from "excalibur";
import { createUiFont } from "../../../shared/ui.ts";
import { FloatingTextComponent } from "../components/floatingTextComponent.ts";

const floatingFontCache = new Map<string, Font>();

function getFloatingFont(colorHex: string, size: number): Font {
  const key = `${colorHex}|${String(size)}`;
  let cached = floatingFontCache.get(key);
  if (!cached) {
    cached = createUiFont({
      size,
      bold: true,
      color: Color.fromHex(colorHex),
      textAlign: TextAlign.Center,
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
