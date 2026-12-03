import { Actor, Color, Scene, TextAlign, vec, type Engine } from "excalibur";
import type { GameContext } from "../../shared/types.ts";
import { createUiButton, createUiLabel, type UiButtonHandle } from "../../shared/ui.ts";

const COLOR_BG = Color.fromHex("#142857");
const COLOR_HINT = Color.fromHex("#dbeafe");
const COLOR_BTN = Color.fromHex("#1d4ed8");
const COLOR_BTN_STROKE = Color.fromHex("#60a5fa");

class GameTwoScene extends Scene {
  private backButton: UiButtonHandle | null = null;

  constructor(private readonly context: GameContext) {
    super();
  }

  override onActivate(): void {
    this.backButton?.resetPointer();
    this.context.debug?.register({
      gameId: "game-two",
      title: "Game 2",
      getState: () => ({ status: "ready" }),
      controls: [
        {
          kind: "action",
          id: "returnToLauncher",
          label: "Return to Launcher",
          run: () => {
            this.context.returnToLauncher();
          },
        },
      ],
    });
  }

  override onDeactivate(): void {
    this.context.debug?.unregister("game-two");
    const engine = this.engine as Engine | undefined;
    if (engine) {
      engine.canvas.style.cursor = "default";
    }
  }

  override onInitialize(engine: Engine): void {
    const bg = new Actor({
      pos: vec(engine.drawWidth / 2, engine.drawHeight / 2),
      width: engine.drawWidth,
      height: engine.drawHeight,
      color: COLOR_BG,
    });
    this.add(bg);

    const title = createUiLabel({
      text: "Game 2",
      pos: vec(engine.drawWidth / 2, engine.drawHeight / 2 - 58),
      size: 96,
      bold: true,
      color: Color.White,
      textAlign: TextAlign.Center,
    });
    this.add(title);

    const hint = createUiLabel({
      text: "Press B / Menu / Esc or click Back to return to the launcher",
      pos: vec(engine.drawWidth / 2, engine.drawHeight / 2 + 44),
      size: 24,
      color: COLOR_HINT,
      textAlign: TextAlign.Center,
    });
    this.add(hint);

    this.backButton = createUiButton({
      text: "Back to Launcher",
      pos: vec(engine.drawWidth / 2, engine.drawHeight / 2 + 124),
      width: 260,
      height: 58,
      color: COLOR_BTN,
      strokeColor: COLOR_BTN_STROKE,
      lineWidth: 3,
      fontSize: 22,
      onClick: () => {
        this.context.returnToLauncher();
      },
    });
    this.add(this.backButton.actor);
  }

  override onPreUpdate(): void {
    if (this.context.input.justPressed("cancel") || this.context.input.justPressed("pause")) {
      this.context.returnToLauncher();
    }
  }
}

export function createGameTwoScene(context: GameContext): Scene {
  return new GameTwoScene(context);
}
