import {
  Actor,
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

class GameOneScene extends Scene {
  constructor(private readonly context: GameContext) {
    super();
  }

  override onInitialize(engine: Engine): void {
    const bg = new Actor({
      pos: vec(engine.drawWidth / 2, engine.drawHeight / 2),
      width: engine.drawWidth,
      height: engine.drawHeight,
      color: Color.fromHex("#0d3b22"),
    });
    this.add(bg);

    const title = new Label({
      text: "Game 1",
      pos: vec(engine.drawWidth / 2, engine.drawHeight / 2 - 40),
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
        color: Color.fromHex("#d7f5dc"),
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
        color: Color.fromHex("#107c10"),
        strokeColor: Color.fromHex("#2ec24f"),
        lineWidth: 3,
      }),
    );
    const backLabel = new Label({
      text: "Back to Launcher",
      pos: vec(0, 8),
      font: new Font({
        family: "Segoe UI, system-ui, sans-serif",
        size: 22,
        unit: FontUnit.Px,
        bold: true,
        color: Color.White,
        textAlign: TextAlign.Center,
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

export const gameOne: GameModule = {
  id: "game-one",
  title: "Game 1",
  description: "Example Excalibur.js scene to verify launching and returning to the menu.",
  previewImage: previewUrl,
  createScene(context: GameContext): Scene {
    return new GameOneScene(context);
  },
};
