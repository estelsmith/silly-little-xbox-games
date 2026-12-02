import { BaseAlign, Color, Label, TextAlign, vec } from "excalibur";
import { createUiLabel } from "../../../shared/ui.ts";
import { FloatingTextComponent } from "../components/floatingTextComponent.ts";

export function createFloatingTextEntity(
  x: number,
  y: number,
  text: string,
  colorHex = "#fde047",
  size = 18,
  lifetimeSec = 0.8,
): Label {
  const label = createUiLabel({
    text,
    pos: vec(x, y),
    z: 45,
    size,
    bold: true,
    color: Color.fromHex(colorHex),
    textAlign: TextAlign.Center,
    baseAlign: BaseAlign.Middle,
  });
  label.addComponent(new FloatingTextComponent(lifetimeSec, 48));
  return label;
}
