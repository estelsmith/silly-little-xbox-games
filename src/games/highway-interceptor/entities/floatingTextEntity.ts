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
  lifetimeSec = 0.9,
): Label {
  const label = new Label({
    name: "highway-floating-text",
    text,
    pos: vec(x, y),
    z: 30,
    font: getFloatingFont(size, colorHex),
  });
  label.addComponent(
    new VfxComponent({
      kind: "floating_text",
      lifetimeSec,
      startScale: 1,
      endScale: 1.08,
      fadeOut: true,
    }),
  );
  configureFloatingTextEntity(label, x, y, text, colorHex, size, lifetimeSec);
  return label;
}

export function configureFloatingTextEntity(
  label: Label,
  x: number,
  y: number,
  text: string,
  colorHex = "#fde047",
  size = 20,
  lifetimeSec = 0.9,
): void {
  label.pos.setTo(x, y);
  label.vel.setTo(0, -56);
  label.text = text;
  label.font = getFloatingFont(size, colorHex);
  label.scale.setTo(1, 1);
  label.z = 30;
  label.graphics.opacity = 1;
  label.graphics.isVisible = true;
  label.get(VfxComponent).reconfigure({
    kind: "floating_text",
    lifetimeSec,
    startScale: 1,
    endScale: 1.08,
    fadeOut: true,
    scrollWithRoad: false,
  });
}
