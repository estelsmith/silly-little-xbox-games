import {
  Actor,
  type Canvas,
  Color,
  CoordPlane,
  PointerComponent,
  Rectangle,
  type Scene,
  vec,
} from "excalibur";
import { optimizeStaticActor } from "../../../shared/poolable.ts";
import {
  bindPointerClick,
  createCrispCanvas,
  type PointerClickHandle,
} from "../../../shared/ui.ts";
import { freePicture } from "../art/bitmaps.ts";
import { INK, type InkName } from "../art/palette.ts";
import type { UiInput } from "../contracts.ts";

interface Box {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

type Watched = string | number | boolean | null;

/**
 * Remembers the values something was last drawn with. Call `put` for each one, then `settle`,
 * which says whether any of them moved. Allocates nothing once it has seen a full set.
 */
class Watch {
  private readonly seen: Watched[] = [];
  private at = 0;
  private moved = true;

  put(value: Watched): this {
    if (this.seen[this.at] !== value) {
      this.seen[this.at] = value;
      this.moved = true;
    }
    this.at += 1;
    return this;
  }

  settle(): boolean {
    const moved = this.moved || this.at !== this.seen.length;
    this.seen.length = this.at;
    this.at = 0;
    this.moved = false;
    return moved;
  }
}

/** Room around a card for its focus outline and shadow. */
const PAD = 14;

export interface CardOptions extends Box {
  readonly name: string;
  readonly z: number;
  /** Draws in the card's own coordinates: (0, 0) is its top-left corner. */
  readonly draw: (ctx: CanvasRenderingContext2D) => void;
}

/** A piece of paper on the screen. Redrawn only when a watched value changes. */
export class PaperCard {
  readonly actor: Actor;
  readonly box: Box;
  private canvas: Canvas | null = null;
  private readonly watch = new Watch();
  private readonly draw: (ctx: CanvasRenderingContext2D) => void;

  constructor(
    private readonly scene: Scene,
    options: CardOptions,
    interactive = false,
  ) {
    const { x, y, w, h } = options;
    this.box = { x, y, w, h };
    this.draw = options.draw;
    this.actor = new Actor({
      name: `tidewrack-ui-${options.name}`,
      pos: vec(x + w / 2, y + h / 2),
      width: w,
      height: h,
      z: options.z,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.actor, { screenSpace: true, keepPointer: interactive });
    this.actor.graphics.isVisible = false;
    scene.add(this.actor);
  }

  get visible(): boolean {
    return this.actor.graphics.isVisible;
  }

  /** Adds a value to compare. Finish with `sync`. */
  put(value: Watched): this {
    this.watch.put(value);
    return this;
  }

  sync(): void {
    if (this.watch.settle()) {
      this.canvas?.flagDirty();
    }
  }

  setVisible(visible: boolean): void {
    if (visible === this.visible) {
      return;
    }
    this.actor.graphics.isVisible = visible;
    if (visible && !this.canvas) {
      const { w, h } = this.box;
      this.canvas = createCrispCanvas({
        width: w + PAD * 2,
        height: h + PAD * 2,
        draw: (ctx) => {
          ctx.save();
          ctx.translate(PAD, PAD);
          this.draw(ctx);
          ctx.restore();
        },
      });
      this.actor.graphics.use(this.canvas);
    }
  }

  /** Moves the whole card. Cheap: nothing is redrawn. */
  shift(dx: number, dy: number): void {
    const { x, y, w, h } = this.box;
    this.actor.pos.setTo(x + w / 2 + dx, y + h / 2 + dy);
  }

  /** Hides the card and gives its bitmap back. */
  release(): void {
    this.setVisible(false);
    if (this.canvas) {
      this.actor.graphics.remove("default");
      freePicture(this.canvas, this.scene.engine);
      this.canvas = null;
    }
  }

  dispose(): void {
    this.release();
    this.scene.remove(this.actor);
  }
}

const LIFT = 6;
const WIGGLE_SEC = 0.35;

export interface ButtonOptions extends Box {
  readonly name: string;
  readonly z: number;
  readonly draw: (ctx: CanvasRenderingContext2D, focused: boolean) => void;
  /** False while something else has the screen, such as the pause overlay. */
  readonly isLive: () => boolean;
}

/** A card that can be focused and clicked. Clicks wait here until the next `handleInput`. */
export class PaperButton extends PaperCard {
  private readonly pointer: PointerClickHandle;
  private focused = false;
  private clicked = false;
  private wiggleSec = 0;

  constructor(scene: Scene, options: ButtonOptions) {
    super(
      scene,
      {
        ...options,
        draw: (ctx) => {
          options.draw(ctx, this.focused);
        },
      },
      true,
    );
    this.pointer = bindPointerClick(this.actor, {
      isEnabled: () => this.visible && options.isLive(),
      onClick: () => {
        this.clicked = true;
      },
    });
  }

  contains(x: number, y: number): boolean {
    const box = this.box;
    return x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h;
  }

  setFocused(focused: boolean): void {
    if (focused !== this.focused) {
      this.focused = focused;
      this.wiggleSec = focused ? WIGGLE_SEC : 0;
      this.actor.rotation = 0;
      this.shift(0, focused ? -LIFT : 0);
    }
  }

  override sync(): void {
    this.put(this.focused);
    super.sync();
  }

  animate(dtSec: number): void {
    if (this.wiggleSec > 0) {
      this.wiggleSec = Math.max(0, this.wiggleSec - dtSec);
      this.actor.rotation = Math.sin(this.wiggleSec * 36) * 0.05 * (this.wiggleSec / WIGGLE_SEC);
    }
  }

  settle(): void {
    this.wiggleSec = 0;
    this.actor.rotation = 0;
  }

  takeClick(): boolean {
    const { clicked } = this;
    this.clicked = false;
    return clicked;
  }

  resetPointer(): void {
    this.clicked = false;
    this.pointer.resetPointer();
  }

  override release(): void {
    this.resetPointer();
    super.release();
  }

  override dispose(): void {
    this.pointer.dispose();
    super.dispose();
  }
}

/** One set of buttons with one focus, moved by direction, by hovering or by clicking. */
export class FocusGroup {
  readonly buttons: PaperButton[] = [];
  private current = 0;

  get index(): number {
    return this.current;
  }

  /** Hidden or unknown buttons are ignored. */
  set(index: number): boolean {
    const next = this.buttons[index];
    if (!next?.visible || index === this.current) {
      return false;
    }
    this.current = index;
    return true;
  }

  /**
   * Call from `sync`, after visibility: focus never rests on something hidden. Pass false when
   * another group has the controls, so that only one thing on screen looks chosen.
   */
  sync(active = true): void {
    if (!this.buttons[this.current]?.visible) {
      this.current = Math.max(
        0,
        this.buttons.findIndex((button) => button.visible),
      );
    }
    this.buttons.forEach((button, index) => {
      button.setFocused(active && button.visible && index === this.current);
      button.sync();
    });
  }

  /** Nearest button that way, or the far end of the same line when there is none. */
  move(dx: number, dy: number): boolean {
    const from = this.buttons[this.current]?.box;
    if (!from) {
      return false;
    }
    let ahead = -1;
    let aheadCost = Infinity;
    let behind = -1;
    let behindCost = Infinity;
    this.buttons.forEach((button, index) => {
      if (!button.visible || index === this.current) {
        return;
      }
      const { box } = button;
      const x = box.x + box.w / 2 - from.x - from.w / 2;
      const y = box.y + box.h / 2 - from.y - from.h / 2;
      const along = x * dx + y * dy;
      const across = Math.abs(x * dy) + Math.abs(y * dx);
      if (along > 1) {
        const cost = along + across * 2;
        if (cost < aheadCost) {
          ahead = index;
          aheadCost = cost;
        }
      } else if (along < -1) {
        const cost = along + across * 4;
        if (cost < behindCost) {
          behind = index;
          behindCost = cost;
        }
      }
    });
    return this.set(ahead >= 0 ? ahead : behind);
  }

  /** Applies directions and hovering. True when the focus moved. */
  steer(input: Readonly<UiInput>): boolean {
    const dx = Number(input.right) - Number(input.left);
    const dy = Number(input.down) - Number(input.up);
    let moved = false;
    if (dx !== 0 || dy !== 0) {
      moved = this.move(dy === 0 ? dx : 0, dy);
    }
    if (input.pointerMoved) {
      const over = this.buttons.findIndex(
        (button) => button.visible && button.contains(input.pointerX, input.pointerY),
      );
      moved = (over >= 0 && this.set(over)) || moved;
    }
    return moved;
  }

  /** Index of the visible button clicked since the last call, or -1. */
  clicked(): number {
    let chosen = -1;
    this.buttons.forEach((button, index) => {
      if (button.takeClick() && button.visible) {
        chosen = index;
      }
    });
    if (chosen >= 0) {
      this.set(chosen);
    }
    return chosen;
  }

  /** Index of the button chosen this frame by click or confirm, or -1. */
  pressed(input: Readonly<UiInput>): number {
    const clicked = this.clicked();
    if (clicked >= 0) {
      return clicked;
    }
    return input.confirm && this.buttons[this.current]?.visible ? this.current : -1;
  }

  resetPointers(): void {
    for (const button of this.buttons) {
      button.resetPointer();
    }
  }
}

const inkColors = new Map<InkName, Color>();

export function inkColor(ink: InkName): Color {
  let color = inkColors.get(ink);
  if (!color) {
    color = Color.fromHex(INK[ink]);
    inkColors.set(ink, color);
  }
  return color;
}

export interface BarOptions extends Box {
  readonly name: string;
  readonly z: number;
  readonly ink: InkName;
  /** Fills upwards instead of to the right. */
  readonly upwards?: boolean;
}

/** A fill of fixed size, stretched by scale so its bitmap never changes. */
export class PaperBar {
  readonly actor: Actor;
  private readonly rect: Rectangle;
  private readonly upwards: boolean;
  private ratio = -1;
  private ink: InkName;

  constructor(
    private readonly scene: Scene,
    options: BarOptions,
  ) {
    const { x, y, w, h } = options;
    this.upwards = options.upwards ?? false;
    this.ink = options.ink;
    this.actor = new Actor({
      name: `tidewrack-ui-${options.name}`,
      pos: this.upwards ? vec(x + w / 2, y + h) : vec(x, y + h / 2),
      anchor: this.upwards ? vec(0.5, 1) : vec(0, 0.5),
      z: options.z,
      coordPlane: CoordPlane.Screen,
    });
    this.actor.removeComponent(PointerComponent, true);
    optimizeStaticActor(this.actor, { screenSpace: true });
    this.rect = new Rectangle({ width: w, height: h, color: inkColor(options.ink) });
    this.actor.graphics.use(this.rect);
    this.actor.graphics.isVisible = false;
    scene.add(this.actor);
  }

  /** Whole-pixel steps, so tiny changes cost nothing. */
  setRatio(ratio: number): void {
    const next = Math.round(Math.min(1, Math.max(0, ratio)) * 200) / 200;
    if (next !== this.ratio) {
      this.ratio = next;
      this.actor.scale.setTo(this.upwards ? 1 : next, this.upwards ? next : 1);
    }
  }

  setInk(ink: InkName): void {
    if (ink !== this.ink) {
      this.ink = ink;
      this.rect.color = inkColor(ink);
    }
  }

  setVisible(visible: boolean): void {
    if (this.actor.graphics.isVisible !== visible) {
      this.actor.graphics.isVisible = visible;
    }
  }

  dispose(): void {
    this.actor.graphics.remove("default");
    this.scene.remove(this.actor);
  }
}
