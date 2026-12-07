import { BaseAlign, Color, Label, TextAlign, vec } from "excalibur";
import { createUiFont } from "../../../shared/ui.ts";
import { VfxComponent } from "../components/vfxComponent.ts";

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
    vel: vec(0, -44),
    z: 34,
    font: getFloatingFont(size, colorHex),
  });
  label.addComponent(new VfxComponent(lifetimeSec));
  return label;
}
