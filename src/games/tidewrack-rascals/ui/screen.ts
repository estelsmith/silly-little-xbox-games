import { type Actor, CoordPlane, type Scene } from "excalibur";
import type { UiSoundEffects } from "../../../shared/types.ts";
import { createDimBackdropActor, getCachedColor } from "../../../shared/ui.ts";
import {
  type DeviceKind,
  type GameCommand,
  type GameSettings,
  type GameState,
  type RunState,
  type UiInput,
  VIEW_H,
  VIEW_W,
} from "../contracts.ts";
import {
  type BarOptions,
  type ButtonOptions,
  type CardOptions,
  FocusGroup,
  PaperBar,
  PaperButton,
  PaperCard,
} from "./paperCard.ts";

export interface UiDeps {
  readonly dispatch: (command: GameCommand) => boolean;
  readonly getDevice: () => DeviceKind;
  readonly getSettings: () => GameSettings;
  readonly setSettings: (settings: GameSettings) => void;
  readonly getSavedRun: () => RunState | null;
  readonly getRecords: () => { readonly bestScore: number; readonly voyagesWon: number };
  readonly newSeed: () => number;
  readonly returnToLauncher: () => void;
  readonly uiSounds?: UiSoundEffects;
}

/** What every screen is handed when it is made. */
export interface UiContext {
  readonly scene: Scene;
  readonly deps: UiDeps;
  readonly isLive: () => boolean;
}

interface Screen {
  build(): void;
  setVisible(visible: boolean): void;
  /** True when cancel was used up here. */
  handleInput(input: Readonly<UiInput>, state: GameState): boolean;
  sync(state: GameState): void;
  setFocus(index: number): void;
  resetPointers(): void;
  dispose(): void;
}

/** HUD from here up, screens from 50, notices on top. All below the pause overlay at 60. */
export const Z_HUD = 40;
export const Z_SCREEN = 50;
export const Z_PURSE = 56;
export const Z_NOTICE = 57;

/** Shared by the HUD and the screens: owns cards, bars and buttons and cleans up after them. */
export abstract class PaperLayer {
  private readonly cards: PaperCard[] = [];
  private readonly bars: PaperBar[] = [];
  private readonly backdrops: Actor[] = [];
  protected shown = false;

  constructor(protected readonly ui: UiContext) {}

  get visible(): boolean {
    return this.shown;
  }

  abstract build(): void;

  protected card(options: CardOptions): PaperCard {
    const card = new PaperCard(this.ui.scene, options);
    this.cards.push(card);
    return card;
  }

  protected button(options: Omit<ButtonOptions, "isLive">, group: FocusGroup): PaperButton {
    const button = new PaperButton(this.ui.scene, { ...options, isLive: this.ui.isLive });
    this.cards.push(button);
    group.buttons.push(button);
    return button;
  }

  protected bar(options: BarOptions): PaperBar {
    const bar = new PaperBar(this.ui.scene, options);
    this.bars.push(bar);
    return bar;
  }

  /** Full-screen colour behind a screen. Follows the layer's own visibility. */
  protected backdrop(hex: string, z: number): void {
    const actor = createDimBackdropActor({
      width: VIEW_W,
      height: VIEW_H,
      color: getCachedColor(hex),
      z,
      name: "tidewrack-ui-backdrop",
      coordPlane: CoordPlane.Screen,
    });
    actor.graphics.isVisible = false;
    this.ui.scene.add(actor);
    this.backdrops.push(actor);
  }

  /** Hiding releases every bitmap; showing leaves it to `sync` to pick what is needed. */
  setVisible(visible: boolean): void {
    if (visible === this.shown) {
      return;
    }
    this.shown = visible;
    for (const backdrop of this.backdrops) {
      backdrop.graphics.isVisible = visible;
    }
    if (!visible) {
      for (const card of this.cards) {
        card.release();
      }
      for (const bar of this.bars) {
        bar.setVisible(false);
      }
    }
  }

  resetPointers(): void {
    for (const card of this.cards) {
      if (card instanceof PaperButton) {
        card.resetPointer();
      }
    }
  }

  animate(dtSec: number): void {
    for (const card of this.cards) {
      if (card instanceof PaperButton) {
        card.animate(dtSec);
      }
    }
  }

  /** Ends every small motion at once, for screenshots. */
  settle(): void {
    for (const card of this.cards) {
      if (card instanceof PaperButton) {
        card.settle();
      }
    }
  }

  dispose(): void {
    this.shown = false;
    for (const card of this.cards) {
      card.dispose();
    }
    for (const bar of this.bars) {
      bar.dispose();
    }
    for (const backdrop of this.backdrops) {
      this.ui.scene.remove(backdrop);
    }
    this.cards.length = 0;
    this.bars.length = 0;
    this.backdrops.length = 0;
  }
}

export abstract class PaperScreen extends PaperLayer implements Screen {
  protected readonly focus = new FocusGroup();

  abstract handleInput(input: Readonly<UiInput>, state: GameState): boolean;
  abstract sync(state: GameState): void;

  setFocus(index: number): void {
    this.focus.set(index);
  }

  getFocus(): number {
    return this.focus.index;
  }

  /**
   * Moves the focus, with its sound, and returns the button chosen this frame or -1. Going back to
   * the launcher has a sound of its own, so the button for that, `exit`, is silent.
   */
  protected choose(input: Readonly<UiInput>, group: FocusGroup = this.focus, exit = -1): number {
    if (group.steer(input)) {
      this.ui.deps.uiSounds?.playMove();
    }
    const pressed = group.pressed(input);
    if (pressed >= 0 && pressed !== exit) {
      this.ui.deps.uiSounds?.playConfirm();
    }
    return pressed;
  }

  override dispose(): void {
    super.dispose();
    this.focus.buttons.length = 0;
  }
}
