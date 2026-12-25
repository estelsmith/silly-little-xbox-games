import {
  Actor,
  BoundingBox,
  CollisionType,
  Color,
  type ExcaliburGraphicsContext,
  Font,
  FontUnit,
  BaseAlign,
  Label,
  type Scene,
  TextAlign,
  vec,
} from "excalibur";
import { optimizeStaticActor } from "../../../shared/poolable.ts";
import { UI_FONT_FAMILY } from "../../../shared/ui.ts";
import { INK, type InkName } from "../art/palette.ts";

const PARK_X = -10_000;
const PARK_Y = -10_000;

/** World-space actors hang on the scene, raft-local ones on the raft's root actor. */
export type SpriteHost = Pick<Scene, "add"> | Actor;

const paints = new Map<InkName, Color>();

/** One shared, never-changed Color per ink. */
export function paint(ink: InkName): Color {
  let color = paints.get(ink);
  if (!color) {
    color = Color.fromHex(INK[ink]);
    paints.set(ink, color);
  }
  return color;
}

function attach(host: SpriteHost, actor: Actor): void {
  if (host instanceof Actor) {
    host.addChild(actor);
  } else {
    host.add(actor);
  }
}

/** A parked sprite. Everything here is moved by hand, never by velocity, so pausing is free. */
export function createSprite(host: SpriteHost, name: string, z: number): Actor {
  const actor = new Actor({
    name: `tidewrack-${name}`,
    pos: vec(PARK_X, PARK_Y),
    z,
    collisionType: CollisionType.PreventCollision,
  });
  actor.graphics.isVisible = false;
  optimizeStaticActor(actor);
  attach(host, actor);
  return actor;
}

/** An actor with no bitmap at all: `draw` runs every frame, in the actor's own space. */
export function createDrawnActor(
  host: SpriteHost,
  name: string,
  z: number,
  bounds: BoundingBox,
  draw: (ctx: ExcaliburGraphicsContext) => void,
): Actor {
  const actor = createSprite(host, name, z);
  actor.graphics.localBounds = bounds;
  actor.graphics.onPostDraw = draw;
  actor.pos.setTo(0, 0);
  actor.graphics.isVisible = true;
  return actor;
}

const SHEET_CORNER = vec(0, 0);

/** Flat sheet of one ink, `width` x `height`, hung from its top-left corner. */
export class FlatSheet {
  readonly actor: Actor;
  ink: InkName;

  constructor(
    host: SpriteHost,
    name: string,
    z: number,
    width: number,
    height: number,
    ink: InkName,
  ) {
    this.ink = ink;
    this.actor = createDrawnActor(
      host,
      name,
      z,
      BoundingBox.fromDimension(width, height, vec(0, 0)),
      (ctx) => {
        ctx.drawRectangle(SHEET_CORNER, width, height, paint(this.ink));
      },
    );
  }
}

export function setVisible(actor: Actor, visible: boolean): void {
  if (actor.graphics.isVisible !== visible) {
    actor.graphics.isVisible = visible;
  }
}

export function setZ(actor: Actor, z: number): void {
  // Changing z re-sorts the whole scene, so only do it when needed.
  if (actor.z !== z) {
    actor.z = z;
  }
}

/** Puts a sprite somewhere, right way up unless told otherwise. */
export function pose(
  actor: Actor,
  x: number,
  y: number,
  scale = 1,
  rotation = 0,
  flip = false,
): void {
  actor.pos.setTo(x, y);
  if (actor.scale.x !== scale || actor.scale.y !== scale) {
    actor.scale.setTo(scale, scale);
  }
  if (actor.rotation !== rotation) {
    actor.rotation = rotation;
  }
  if (actor.graphics.flipHorizontal !== flip) {
    actor.graphics.flipHorizontal = flip;
  }
}

const NO_STAMP = -1;

/**
 * Fixed number of sprites, handed out afresh every frame: `begin`, then `next` once per thing to
 * show, then `end` to park the rest.
 */
export class SpritePool {
  readonly actors: readonly Actor[];
  private readonly stamps: number[];
  private cursor = 0;
  private shown = 0;

  constructor(host: SpriteHost, name: string, size: number, z: number) {
    this.actors = Array.from({ length: size }, (_, i) =>
      createSprite(host, `${name}-${String(i)}`, z),
    );
    this.stamps = this.actors.map(() => NO_STAMP);
  }

  get active(): number {
    return this.shown;
  }

  begin(): void {
    this.cursor = 0;
  }

  /** The next sprite, already visible, or null when the pool is used up. */
  next(): Actor | null {
    const actor = this.actors[this.cursor];
    if (!actor) {
      return null;
    }
    this.cursor += 1;
    setVisible(actor, true);
    return actor;
  }

  /**
   * True when the sprite just handed out last showed something else. `stamp` is any number that
   * names its picture; it saves building an art id for every sprite on every frame.
   */
  isStale(stamp: number): boolean {
    const slot = this.cursor - 1;
    if (this.stamps[slot] === stamp) {
      return false;
    }
    this.stamps[slot] = stamp;
    return true;
  }

  end(): void {
    for (let i = this.cursor; i < this.shown; i += 1) {
      const actor = this.actors[i];
      if (actor) {
        setVisible(actor, false);
        actor.pos.setTo(PARK_X, PARK_Y);
      }
    }
    this.shown = this.cursor;
  }

  hideAll(): void {
    this.begin();
    this.end();
  }
}

function createTextFont(ink: InkName): Font {
  return new Font({
    family: UI_FONT_FAMILY,
    size: 24,
    unit: FontUnit.Px,
    bold: true,
    color: paint(ink),
    textAlign: TextAlign.Center,
    baseAlign: BaseAlign.Middle,
    // Hard-edged, like every other shadow in the game.
    shadow: { blur: 0, offset: vec(3, 3), color: paint("ink") },
  });
}

const TEXT_SEC = 1.4;
const TEXT_RISE = 44;
const TEXT_STACK_SEC = 0.45;
const TEXT_LINE = 28;

/** Short words that float up and away. The oldest makes room when all are busy. */
export class FloatingTexts {
  readonly labels: readonly Label[];
  private readonly left: number[];
  private readonly good: Font = createTextFont("cream");
  private readonly bad: Font = createTextFont("coral");

  constructor(host: SpriteHost, size: number, z: number) {
    this.labels = Array.from({ length: size }, (_, i) => {
      const label = new Label({
        name: `tidewrack-text-${String(i)}`,
        text: "",
        pos: vec(PARK_X, PARK_Y),
        z,
        collisionType: CollisionType.PreventCollision,
        font: this.good,
      });
      label.graphics.isVisible = false;
      optimizeStaticActor(label);
      attach(host, label);
      return label;
    });
    this.left = this.labels.map(() => 0);
  }

  get active(): number {
    let count = 0;
    for (const left of this.left) {
      count += left > 0 ? 1 : 0;
    }
    return count;
  }

  show(text: string, x: number, y: number, bad = false): void {
    let slot = 0;
    let newer = 0;
    this.left.forEach((left, i) => {
      if (left < (this.left[slot] ?? 0)) {
        slot = i;
      }
      newer += left > TEXT_SEC - TEXT_STACK_SEC ? 1 : 0;
    });
    const label = this.labels[slot];
    if (!label) {
      return;
    }
    this.left[slot] = TEXT_SEC;
    label.font = bad ? this.bad : this.good;
    label.text = text;
    label.pos.setTo(x, y - TEXT_LINE * newer);
    label.graphics.opacity = 1;
    setVisible(label, true);
  }

  step(dtSec: number): void {
    if (dtSec <= 0) {
      return;
    }
    this.labels.forEach((label, i) => {
      const before = this.left[i] ?? 0;
      if (before <= 0) {
        return;
      }
      const left = before - dtSec;
      this.left[i] = left;
      if (left <= 0) {
        setVisible(label, false);
        label.pos.setTo(PARK_X, PARK_Y);
        return;
      }
      label.pos.y -= (TEXT_RISE * dtSec) / TEXT_SEC;
      label.graphics.opacity = Math.min(1, (left / TEXT_SEC) * 2.5);
    });
  }

  clear(): void {
    this.labels.forEach((label, i) => {
      this.left[i] = 0;
      setVisible(label, false);
    });
  }
}
