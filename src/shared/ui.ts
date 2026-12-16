import {
  Actor,
  BaseAlign,
  BoundingBox,
  Canvas,
  CollisionType,
  Color,
  CoordPlane,
  Font,
  FontUnit,
  ImageFiltering,
  Label,
  PointerButton,
  PointerComponent,
  PointerType,
  Rectangle,
  TextAlign,
  vec,
  type ExcaliburGraphicsContext,
  type Vector,
} from "excalibur";

export const UI_FONT_FAMILY = "Segoe UI, system-ui, sans-serif";
export const UI_CANVAS_QUALITY = 2;
export const SCORE_FORMATTER = new Intl.NumberFormat("en-US");

const cachedColors = new Map<string, Color>();

/**
 * Returns a cached immutable `Color` parsed from a hex string so HUD banners
 * and particle bursts avoid allocating per-event `Color.fromHex` instances.
 */
export function getCachedColor(hex: string): Color {
  let color = cachedColors.get(hex);
  if (!color) {
    color = Color.fromHex(hex);
    cachedColors.set(hex, color);
  }
  return color;
}

const DIM_BACKDROP_POS = vec(0, 0);

export interface DimBackdropOptions {
  readonly width: number;
  readonly height: number;
  readonly color: Color;
  readonly z: number;
  readonly name?: string;
  readonly coordPlane?: CoordPlane;
}

/**
 * Creates a zero-bitmap full-screen dim backdrop rendered directly via
 * `ctx.drawRectangle` in `onPostDraw` (avoiding 3.7 MB `<canvas>` + WebGLTexture).
 */
export function createDimBackdropActor(options: DimBackdropOptions): Actor {
  const actor = new Actor({
    name: options.name ?? "overlay-dim-backdrop",
    pos: vec(0, 0),
    z: options.z,
    coordPlane: options.coordPlane,
    collisionType: CollisionType.PreventCollision,
  });
  actor.removeComponent(PointerComponent, true);
  actor.addTag("ex.is_sleeping");
  actor.graphics.forceOnScreen = true;
  actor.graphics.localBounds = BoundingBox.fromDimension(options.width, options.height, vec(0, 0));
  actor.graphics.onPostDraw = (ctx: ExcaliburGraphicsContext): void => {
    ctx.drawRectangle(DIM_BACKDROP_POS, options.width, options.height, options.color);
  };
  return actor;
}

export interface CrispCanvasOptions {
  readonly width: number;
  readonly height: number;
  readonly draw: (ctx: CanvasRenderingContext2D) => void;
  readonly cache?: boolean;
  readonly quality?: number;
}

/**
 * Creates a supersampled, blended Excalibur Canvas graphic so procedural vector
 * shapes and text stay sharp on 1080p, 1440p, Retina, and 4K displays.
 */
export function createCrispCanvas(options: CrispCanvasOptions): Canvas {
  return new Canvas({
    width: options.width,
    height: options.height,
    cache: options.cache ?? true,
    quality: options.quality ?? UI_CANVAS_QUALITY,
    smoothing: true,
    filtering: ImageFiltering.Blended,
    draw: options.draw,
  });
}

/**
 * Computes the WebGL backing pixel ratio needed to keep a logical 16:9 canvas
 * sharp across 1080p/1440p monitors, Retina displays, and 4K TVs while capping
 * GPU fill-rate cost at `maxPixelRatio`.
 */
export function computeRenderPixelRatio(
  viewportWidth: number,
  viewportHeight: number,
  devicePixelRatio: number,
  logicalWidth = 1280,
  logicalHeight = 720,
  maxPixelRatio = 2,
): number {
  const safeDpr = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  const safeW = Number.isFinite(viewportWidth) && viewportWidth > 0 ? viewportWidth : logicalWidth;
  const safeH =
    Number.isFinite(viewportHeight) && viewportHeight > 0 ? viewportHeight : logicalHeight;
  const fitScale = Math.min(safeW / logicalWidth, safeH / logicalHeight);
  const desired = Math.max(safeDpr, fitScale * safeDpr);
  return Math.max(1, Math.min(maxPixelRatio, desired));
}

export function traceRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export interface PointerClickOptions {
  readonly isEnabled?: () => boolean;
  readonly onHover?: () => void;
  readonly onClick: () => void;
}

export interface PointerClickHandle {
  resetPointer(): void;
  dispose(): void;
}

export function isPrimaryPointerButton(
  event?: { readonly button?: PointerButton; readonly pointerType?: PointerType } | null,
): boolean {
  const button = event?.button;
  if (button === undefined || button === PointerButton.Left) {
    return true;
  }
  return event?.pointerType === PointerType.Touch;
}

/**
 * Attaches matched pointerdown -> pointerup click handling (with pointerleave cancellation)
 * to any interactive Excalibur Actor so clicks never bleed across scene/overlay transitions.
 */
export function bindPointerClick(actor: Actor, options: PointerClickOptions): PointerClickHandle {
  let pointerDownInside = false;

  const enterSub = actor.on("pointerenter", () => {
    if (options.isEnabled && !options.isEnabled()) {
      return;
    }
    options.onHover?.();
  });

  const downSub = actor.on("pointerdown", (event) => {
    if (!isPrimaryPointerButton(event)) {
      return;
    }
    if (options.isEnabled && !options.isEnabled()) {
      return;
    }
    pointerDownInside = true;
  });

  const leaveSub = actor.on("pointerleave", () => {
    pointerDownInside = false;
  });

  const upSub = actor.on("pointerup", (event) => {
    if (!isPrimaryPointerButton(event)) {
      return;
    }
    if (!pointerDownInside) {
      return;
    }
    pointerDownInside = false;
    if (options.isEnabled && !options.isEnabled()) {
      return;
    }
    options.onClick();
  });

  return {
    resetPointer(): void {
      pointerDownInside = false;
    },
    dispose(): void {
      pointerDownInside = false;
      enterSub.close();
      downSub.close();
      leaveSub.close();
      upSub.close();
    },
  };
}

interface UiFontOptions {
  readonly size: number;
  readonly color: Color;
  readonly bold?: boolean;
  readonly textAlign?: TextAlign;
  readonly baseAlign?: BaseAlign;
}

function createUiFont(options: UiFontOptions): Font {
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

const cachedUiFonts = new Map<string, Font>();

/**
 * Returns a cached bold, vertically-centered UI `Font` (used by pooled floating
 * text labels across 2D scenes to avoid allocating a new `Font` on every spawn).
 */
export function getCachedUiFont(
  colorHex: string,
  size: number,
  textAlign: TextAlign = TextAlign.Center,
): Font {
  const key = `${colorHex}|${String(size)}|${textAlign}`;
  let cached = cachedUiFonts.get(key);
  if (!cached) {
    cached = createUiFont({
      size,
      bold: true,
      color: Color.fromHex(colorHex),
      textAlign,
      baseAlign: BaseAlign.Middle,
    });
    cachedUiFonts.set(key, cached);
  }
  return cached;
}

export function clearCachedUiFonts(): void {
  cachedUiFonts.clear();
}

export interface UiLabelOptions extends UiFontOptions {
  readonly text: string;
  readonly pos: Vector;
  readonly z?: number;
  readonly coordPlane?: CoordPlane;
}

export function createUiLabel(options: UiLabelOptions): Label {
  const label = new Label({
    text: options.text,
    pos: options.pos,
    z: options.z,
    coordPlane: options.coordPlane,
    font: createUiFont(options),
  });
  label.removeComponent(PointerComponent, true);
  return label;
}

export interface UiButtonOptions {
  readonly text: string;
  readonly pos: Vector;
  readonly width: number;
  readonly height: number;
  readonly color: Color;
  readonly strokeColor: Color;
  readonly selectedColor?: Color;
  readonly selectedStrokeColor?: Color;
  readonly lineWidth?: number;
  readonly selectedLineWidth?: number;
  readonly selectedScale?: number;
  readonly fontSize?: number;
  readonly textColor?: Color;
  readonly z?: number;
  readonly coordPlane?: CoordPlane;
  readonly isEnabled?: () => boolean;
  readonly onHover?: () => void;
  readonly onClick: () => void;
}

export interface UiButtonHandle {
  readonly actor: Actor;
  readonly label: Label;
  setVisible(visible: boolean): void;
  setFocused(focused: boolean): void;
  resetPointer(): void;
  dispose(): void;
}

export function createUiButton(options: UiButtonOptions): UiButtonHandle {
  const actor = new Actor({
    pos: options.pos,
    width: options.width,
    height: options.height,
    z: options.z,
    coordPlane: options.coordPlane,
  });
  actor.addTag("ex.is_sleeping");
  if (options.coordPlane === CoordPlane.Screen) {
    actor.graphics.forceOnScreen = true;
  }

  const baseLineWidth = options.lineWidth ?? 3;
  const focusedLineWidth = options.selectedLineWidth ?? 5;
  const focusedScale = options.selectedScale ?? 1.05;
  const focusedColor = options.selectedColor ?? options.color;
  const focusedStrokeColor = options.selectedStrokeColor ?? Color.fromHex("#fde047");

  const background = new Rectangle({
    width: options.width,
    height: options.height,
    color: options.color,
    strokeColor: options.strokeColor,
    lineWidth: baseLineWidth,
  });
  actor.graphics.use(background);

  const label = new Label({
    text: options.text,
    pos: vec(0, 0),
    z: options.z !== undefined ? options.z + 1 : undefined,
    coordPlane: options.coordPlane,
    font: createUiFont({
      size: options.fontSize ?? 22,
      bold: true,
      color: options.textColor ?? Color.White,
      textAlign: TextAlign.Center,
      baseAlign: BaseAlign.Middle,
    }),
  });
  label.removeComponent(PointerComponent, true);
  label.addTag("ex.is_sleeping");
  if (options.coordPlane === CoordPlane.Screen) {
    label.graphics.forceOnScreen = true;
  }
  actor.addChild(label);

  const pointerClick = bindPointerClick(actor, {
    isEnabled: options.isEnabled,
    onHover: options.onHover,
    onClick: options.onClick,
  });

  let currentFocused: boolean | null = null;

  return {
    actor,
    label,
    setVisible(visible: boolean): void {
      actor.graphics.isVisible = visible;
      label.graphics.isVisible = visible;
      if (!visible) {
        pointerClick.resetPointer();
      }
    },
    setFocused(focused: boolean): void {
      if (focused === currentFocused) {
        return;
      }
      currentFocused = focused;
      background.color = focused ? focusedColor : options.color;
      background.strokeColor = focused ? focusedStrokeColor : options.strokeColor;
      background.lineWidth = focused ? focusedLineWidth : baseLineWidth;
      if (focused) {
        actor.scale.setTo(focusedScale, focusedScale);
      } else {
        actor.scale.setTo(1, 1);
      }
    },
    resetPointer(): void {
      pointerClick.resetPointer();
    },
    dispose(): void {
      pointerClick.dispose();
    },
  };
}
