import { SCORE_FORMATTER } from "../../../shared/ui.ts";
import { drawArt } from "../art/artRegistry.ts";
import { INK } from "../art/palette.ts";
import { drawPaperPanel, drawPaperText } from "../art/paperUi.ts";
import type { DeviceKind, GameState, UiInput } from "../contracts.ts";
import { regionsFinished } from "../simulation/economy.ts";
import type { PaperCard } from "./paperCard.ts";
import { drawHint, drawParagraph, menuTokens, promptTokens } from "./prompts.ts";
import { PaperScreen, Z_SCREEN } from "./screen.ts";

const PAGE = { x: 200, y: 40, w: 880, h: 536 } as const;
const BUTTONS = ["Sail Again", "Title Page", "Launcher"] as const;
const LAUNCHER = 2;

export class ResultScreen extends PaperScreen {
  private page: PaperCard | null = null;
  private state: GameState | null = null;
  private device: DeviceKind = "gamepad";
  private best = 0;
  private fresh = true;

  build(): void {
    this.backdrop("#14272EB3", Z_SCREEN);
    this.page = this.card({
      name: "gazette",
      ...PAGE,
      z: Z_SCREEN + 1,
      draw: (ctx) => {
        this.drawPage(ctx);
      },
    });
    BUTTONS.forEach((label, index) => {
      const w = 280;
      this.button(
        {
          name: `result-${String(index)}`,
          x: PAGE.x + index * (w + 20),
          y: 612,
          w,
          h: 62,
          z: Z_SCREEN + 1,
          draw: (ctx, focused) => {
            drawPaperPanel(ctx, 0, 0, w, 62, {
              key: `result-${String(index)}`,
              fill: focused ? "cream" : "card",
              focused,
            });
            const tokens =
              index === 0
                ? [...menuTokens("choose", this.device), ` ${label}`]
                : index === LAUNCHER
                  ? [...promptTokens("back", this.device), ` ${label}`]
                  : [label];
            drawHint(ctx, focused || index === LAUNCHER ? tokens : [label], w / 2, 32, {
              size: 27,
              ink: "ink",
              bold: true,
              align: "center",
            });
          },
        },
        this.focus,
      );
    });
  }

  override setVisible(visible: boolean): void {
    if (visible && !this.shown) {
      this.fresh = true;
    }
    super.setVisible(visible);
  }

  handleInput(input: Readonly<UiInput>, _state: GameState): boolean {
    const { deps } = this.ui;
    if (input.cancel) {
      deps.returnToLauncher();
      return true;
    }
    const pressed = this.choose(input, this.focus, LAUNCHER);
    if (pressed === 0) {
      deps.dispatch({
        type: "newRun",
        seed: deps.newSeed(),
        difficulty: deps.getSettings().difficulty,
      });
    } else if (pressed === 1) {
      deps.dispatch({ type: "toTitle" });
    } else if (pressed === LAUNCHER) {
      deps.returnToLauncher();
    }
    return false;
  }

  sync(state: GameState): void {
    const { result } = state;
    this.state = state;
    this.device = this.ui.deps.getDevice();
    if (!result) {
      return;
    }
    this.best = this.ui.deps.getRecords().bestScore;
    this.page?.setVisible(this.shown);
    this.page?.put(result.score).put(result.headline).put(result.cause).put(this.best).sync();
    for (const button of this.focus.buttons) {
      button.setVisible(this.shown);
      button.put(this.device);
    }
    if (this.fresh) {
      this.fresh = false;
      this.focus.set(0);
    }
    this.focus.sync();
  }

  private drawPage(ctx: CanvasRenderingContext2D): void {
    const { state, best } = this;
    const result = state?.result;
    if (!state || !result) {
      return;
    }
    const { run } = state;
    const won = result.outcome === "won";
    const { w, h } = PAGE;
    drawPaperPanel(ctx, 0, 0, w, h, { key: "gazette", fill: "cream" });
    const middle = { ink: "ink", align: "center" } as const;
    drawPaperText(ctx, "THE SOGGY GAZETTE", w / 2, 44, { ...middle, size: 44, bold: true });
    rule(ctx, 76, 4);
    drawPaperText(ctx, "Late Tide Edition. Price: one turnip", w / 2, 96, { ...middle, size: 22 });
    rule(ctx, 116, 2);

    drawParagraph(ctx, result.headline, w / 2, 156, {
      ...middle,
      size: 40,
      bold: true,
      maxWidth: w - 80,
      maxLines: 2,
    });
    const face = won ? "face/otter/fine" : "face/otter/glum";
    drawArt(ctx, face, 108, 282, 1.9);
    drawPaperText(ctx, won ? "Voyage won" : "Voyage over", 200, 252, {
      size: 26,
      ink: "brick",
      bold: true,
    });
    drawParagraph(ctx, result.cause, 200, 288, {
      size: 24,
      ink: "ink",
      maxWidth: 340,
      maxLines: 3,
    });

    drawPaperPanel(ctx, 570, 228, 280, 120, { key: "gazette-score", fill: "straw" });
    drawPaperText(ctx, `Score ${SCORE_FORMATTER.format(result.score)}`, 710, 264, {
      ...middle,
      size: 36,
      bold: true,
      maxWidth: 252,
    });
    const record = result.score > 0 && result.score >= best;
    drawPaperText(
      ctx,
      record ? "Your best yet!" : `Best ${SCORE_FORMATTER.format(best)}`,
      710,
      316,
      { ...middle, size: 24, ink: record ? "brick" : "ink", bold: record, maxWidth: 252 },
    );

    rule(ctx, 372, 2);
    const { tally } = run;
    const facts: readonly (readonly [number, string])[] = [
      [tally.fightsWon, "Fights won"],
      [tally.chestsBanked, "Chests kept"],
      [regionsFinished(run), "Regions passed"],
      [tally.timesSoggy, "Times soggy"],
      [tally.shotsFired, "Fruit thrown"],
      [tally.corksSpent, "Corks spent"],
    ];
    facts.forEach(([value, label], index) => {
      const x = 36 + (index % 3) * 274;
      const y = 412 + Math.floor(index / 3) * 68;
      drawPaperText(ctx, label, x, y, { size: 24, ink: "ink", maxWidth: 176 });
      drawPaperText(ctx, SCORE_FORMATTER.format(value), x + 250, y, {
        size: 30,
        ink: "ink",
        bold: true,
        align: "right",
        maxWidth: 70,
      });
    });
  }
}

function rule(ctx: CanvasRenderingContext2D, y: number, thickness: number): void {
  ctx.fillStyle = INK.ink;
  ctx.fillRect(28, y, PAGE.w - 56, thickness);
}
