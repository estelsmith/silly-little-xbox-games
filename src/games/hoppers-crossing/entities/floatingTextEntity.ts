import { CollisionType, Label, vec } from "excalibur";
import { optimizeStaticActor } from "../../../shared/poolable.ts";
import { getCachedUiFont } from "../../../shared/ui.ts";
import { VfxComponent } from "../components/vfxComponent.ts";
import { FLOATING_TEXT_SPEED_Y } from "../config.ts";

export const VFX_PARK_X = -10_000;
export const VFX_PARK_Y = -10_000;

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
    font: getCachedUiFont(colorHex, size),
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
    font: getCachedUiFont("#fde047", 20),
  });
  label.graphics.isVisible = false;
  label.addComponent(new VfxComponent(0.95, { pooled: true, active: false }));
  optimizeStaticActor(label, { staticMotion: true, forceOnScreen: true });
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
  label.font = getCachedUiFont(colorHex, size);
  label.graphics.opacity = 1;
  label.graphics.isVisible = true;
  label.get(VfxComponent).reconfigure(lifetimeSec, FLOATING_TEXT_SPEED_Y, spawnOrder);
}
