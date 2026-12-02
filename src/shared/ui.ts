import {
  Actor,
  BaseAlign,
  Color,
  Font,
  FontUnit,
  Label,
  Rectangle,
  TextAlign,
  vec,
  type Vector,
} from "excalibur";

export const UI_FONT_FAMILY = "Segoe UI, system-ui, sans-serif";

export interface UiFontOptions {
  readonly size: number;
  readonly color: Color;
  readonly bold?: boolean;
  readonly textAlign?: TextAlign;
  readonly baseAlign?: BaseAlign;
}

export function createUiFont(options: UiFontOptions): Font {
  return new Font({
    family: UI_FONT_FAMILY,
    size: options.size,
    unit: FontUnit.Px,
    bold: options.bold ?? false,
    color: options.color,
    textAlign: options.textAlign ?? TextAlign.Left,
    baseAlign: options.baseAlign ?? BaseAlign.Top,
  });
}

export interface UiLabelOptions extends UiFontOptions {
  readonly text: string;
  readonly pos: Vector;
  readonly z?: number;
}

export function createUiLabel(options: UiLabelOptions): Label {
  return new Label({
    text: options.text,
    pos: options.pos,
    z: options.z,
    font: createUiFont(options),
  });
}

export interface UiButtonOptions {
  readonly text: string;
  readonly pos: Vector;
  readonly width: number;
  readonly height: number;
  readonly color: Color;
  readonly strokeColor: Color;
  readonly lineWidth?: number;
  readonly fontSize?: number;
  readonly textColor?: Color;
  readonly z?: number;
  readonly isEnabled?: () => boolean;
  readonly onClick: () => void;
}

export interface UiButtonHandle {
  readonly actor: Actor;
  readonly label: Label;
  setVisible(visible: boolean): void;
  resetPointer(): void;
}

export function createUiButton(options: UiButtonOptions): UiButtonHandle {
  const actor = new Actor({
    pos: options.pos,
    width: options.width,
    height: options.height,
    z: options.z,
  });

  actor.graphics.use(
    new Rectangle({
      width: options.width,
      height: options.height,
      color: options.color,
      strokeColor: options.strokeColor,
      lineWidth: options.lineWidth ?? 3,
    }),
  );

  const label = new Label({
    text: options.text,
    pos: vec(0, 0),
    z: options.z !== undefined ? options.z + 1 : undefined,
    font: createUiFont({
      size: options.fontSize ?? 22,
      bold: true,
      color: options.textColor ?? Color.White,
      textAlign: TextAlign.Center,
      baseAlign: BaseAlign.Middle,
    }),
  });
  actor.addChild(label);

  let pointerDownOnButton = false;

  actor.on("pointerdown", () => {
    if (options.isEnabled && !options.isEnabled()) {
      return;
    }
    pointerDownOnButton = true;
  });

  actor.on("pointerleave", () => {
    pointerDownOnButton = false;
  });

  actor.on("pointerup", () => {
    if (!pointerDownOnButton) {
      return;
    }
    pointerDownOnButton = false;
    if (options.isEnabled && !options.isEnabled()) {
      return;
    }
    options.onClick();
  });

  return {
    actor,
    label,
    setVisible(visible: boolean): void {
      actor.graphics.isVisible = visible;
      label.graphics.isVisible = visible;
      if (!visible) {
        pointerDownOnButton = false;
      }
    },
    resetPointer(): void {
      pointerDownOnButton = false;
    },
  };
}
