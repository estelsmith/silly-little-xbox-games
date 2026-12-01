import {
  Actor,
  BaseAlign,
  Color,
  Font,
  FontUnit,
  Label,
  Rectangle,
  Scene,
  TextAlign,
  vec,
  type Engine,
} from "excalibur";
import type { GameContext, GameModule } from "../../shared/types.ts";
import previewUrl from "./preview.svg";

class GameTwoScene extends Scene {
  constructor(private readonly context: GameContext) {
    super();
  }

  override onInitialize(engine: Engine): void {
    const bg = new Actor({
      pos: vec(engine.drawWidth / 2, engine.drawHeight / 2),
      width: engine.drawWidth,
      height: engine.drawHeight,
      color: Color.fromHex("#142857"),
    });
    this.add(bg);

    const title = new Label({
      text: "Game 2",
      pos: vec(engine.drawWidth / 2, engine.drawHeight / 2 - 58),
      font: new Font({
        family: "Segoe UI, system-ui, sans-serif",
        size: 96,
        unit: FontUnit.Px,
        bold: true,
        color: Color.White,
        textAlign: TextAlign.Center,
      }),
    });
    this.add(title);

    const hint = new Label({
      text: "Press B / Menu / Esc or click Back to return to the launcher",
      pos: vec(engine.drawWidth / 2, engine.drawHeight / 2 + 44),
      font: new Font({
        family: "Segoe UI, system-ui, sans-serif",
        size: 24,
        unit: FontUnit.Px,
        color: Color.fromHex("#dbeafe"),
        textAlign: TextAlign.Center,
      }),
    });
    this.add(hint);

    const backButton = new Actor({
      pos: vec(engine.drawWidth / 2, engine.drawHeight / 2 + 124),
      width: 260,
      height: 58,
    });
    backButton.graphics.use(
      new Rectangle({
        width: 260,
        height: 58,
        color: Color.fromHex("#1d4ed8"),
        strokeColor: Color.fromHex("#60a5fa"),
        lineWidth: 3,
      }),
    );
    const backLabel = new Label({
      text: "Back to Launcher",
      pos: vec(0, 0),
      font: new Font({
        family: "Segoe UI, system-ui, sans-serif",
        size: 22,
        unit: FontUnit.Px,
        bold: true,
        color: Color.White,
        textAlign: TextAlign.Center,
        baseAlign: BaseAlign.Middle,
      }),
    });
    backButton.addChild(backLabel);
    backButton.on("pointerup", () => {
      this.context.returnToLauncher();
    });
    this.add(backButton);
  }

  override onPreUpdate(): void {
    if (this.context.input.justPressed("cancel") || this.context.input.justPressed("pause")) {
      this.context.returnToLauncher();
    }
  }
}

export const gameTwo: GameModule = {
  id: "game-two",
  title: "Game 2",
  description: "Second example Excalibur.js scene to verify switching between games.",
  previewImage: previewUrl,
  createScene(context: GameContext): Scene {
    return new GameTwoScene(context);
  },
};
