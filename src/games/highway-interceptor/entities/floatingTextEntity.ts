import { Label, vec } from "excalibur";
import { getCachedUiFont } from "../../../shared/ui.ts";
import { VfxComponent } from "../components/vfxComponent.ts";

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
    vel: vec(0, -56),
    z: 30,
    font: getCachedUiFont(colorHex, size),
  });
  label.addComponent(
    new VfxComponent({
      kind: "floating_text",
      lifetimeSec,
      startScale: 1,
      endScale: 1.08,
      fadeOut: true,
      scrollWithRoad: false,
    }),
  );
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
  label.font = getCachedUiFont(colorHex, size);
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
