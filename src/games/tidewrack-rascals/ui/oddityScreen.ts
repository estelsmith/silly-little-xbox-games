import { drawArt } from "../art/artRegistry.ts";
import { drawPaperPanel, drawPaperText } from "../art/paperUi.ts";
import type { DeviceKind, GameState, UiInput } from "../contracts.ts";
import { canAffordOddity, ODDITIES } from "../simulation/oddities.ts";
import { signed } from "./forecast.ts";
import type { PaperButton, PaperCard } from "./paperCard.ts";
import { drawHint, drawParagraph, menuTokens, promptTokens } from "./prompts.ts";
import { PaperScreen, Z_SCREEN } from "./screen.ts";

const OPTIONS = 3;
const CONTINUE = OPTIONS;
const SHEET = { x: 190, y: 166, w: 900, h: 440 } as const;
const ROW_H = 84;

interface Holdings {
  readonly pips: number;
  readonly scrap: number;
  readonly grub: number;
  readonly water: number;
  readonly cheer: number;
}

function holdings(state: GameState): Holdings {
  const { pips, scrap, grub, water, crew } = state.run;
  return { pips, scrap, grub, water, cheer: crew.reduce((sum, member) => sum + member.cheer, 0) };
}

export class OddityScreen extends PaperScreen {
  private sheet: PaperCard | null = null;
  private outcome: PaperCard | null = null;
  private footer: PaperCard | null = null;
  private readonly options: PaperButton[] = [];
  private state: GameState | null = null;
  private device: DeviceKind = "gamepad";
  private changes = "";
  private fresh = true;

  build(): void {
    this.backdrop("#14272E99", Z_SCREEN);
    this.sheet = this.card({
      name: "oddity",
      ...SHEET,
      z: Z_SCREEN + 1,
      draw: (ctx) => {
        this.drawSheet(ctx);
      },
    });
    for (let i = 0; i < OPTIONS; i += 1) {
      this.options.push(
        this.button(
          {
            name: `oddity-option-${String(i)}`,
            x: SHEET.x + 30,
            y: SHEET.y + 128 + i * (ROW_H + 14),
            w: SHEET.w - 60,
            h: ROW_H,
            z: Z_SCREEN + 2,
            draw: (ctx, focused) => {
              this.drawOption(ctx, i, focused);
            },
          },
          this.focus,
        ),
      );
    }
    this.options.push(
      this.button(
        {
          name: "oddity-continue",
          x: 640 - 150,
          y: SHEET.y + SHEET.h - 96,
          w: 300,
          h: 60,
          z: Z_SCREEN + 2,
          draw: (ctx, focused) => {
            drawPaperPanel(ctx, 0, 0, 300, 60, { key: "oddity-go", fill: "cream", focused });
            drawPaperText(ctx, "Back to the chart", 150, 31, {
              size: 26,
              ink: "ink",
              bold: true,
              align: "center",
            });
          },
        },
        this.focus,
      ),
    );
    this.outcome = this.card({
      name: "oddity-outcome",
      x: SHEET.x + 30,
      y: SHEET.y + 124,
      w: SHEET.w - 60,
      h: 196,
      z: Z_SCREEN + 2,
      draw: (ctx) => {
        this.drawOutcome(ctx);
      },
    });
    this.footer = this.card({
      name: "oddity-footer",
      x: SHEET.x,
      y: 634,
      w: SHEET.w,
      h: 46,
      z: Z_SCREEN + 1,
      draw: (ctx) => {
        this.drawFooter(ctx);
      },
    });
  }

  override setVisible(visible: boolean): void {
    if (visible && !this.shown) {
      this.fresh = true;
      this.changes = "";
    }
    super.setVisible(visible);
  }

  handleInput(input: Readonly<UiInput>, state: GameState): boolean {
    const { oddity } = state;
    if (!oddity) {
      return false;
    }
    const pressed = this.choose(input);
    if (oddity.chosen >= 0) {
      if (pressed === CONTINUE || input.cancel) {
        this.ui.deps.dispatch({ type: "leaveOddity" });
        return input.cancel;
      }
      return false;
    }
    if (pressed >= 0 && pressed < OPTIONS) {
      this.pick(state, pressed);
    } else if (input.cancel) {
      // Walking off is the free option, and still shows what came of it.
      this.pick(state, 0);
      return true;
    }
    return false;
  }

  private pick(state: GameState, option: number): void {
    const before = holdings(state);
    if (this.ui.deps.dispatch({ type: "chooseOddity", option })) {
      const after = holdings(state);
      const crew = Math.max(1, state.run.crew.length);
      const lines: [number, string][] = [
        [after.pips - before.pips, "pips"],
        [after.scrap - before.scrap, "scrap"],
        [after.grub - before.grub, "grub"],
        [Math.round((after.cheer - before.cheer) / crew), "Cheer each"],
        [Math.round(after.water - before.water), "Water"],
      ];
      this.changes = lines
        .filter(([amount]) => amount !== 0)
        .map(([amount, name]) => `${signed(amount)} ${name}`)
        .join(",  ");
    }
  }

  sync(state: GameState): void {
    this.state = state;
    this.device = this.ui.deps.getDevice();
    const { oddity } = state;
    const id = oddity?.id ?? null;
    const chosen = oddity?.chosen ?? -1;
    const open = this.shown && oddity !== null;
    this.sheet?.setVisible(open);
    this.sheet?.put(id).sync();
    this.options.forEach((option, index) => {
      option.setVisible(open && (index === CONTINUE) === chosen >= 0);
      option.put(id).put(index < OPTIONS && canAffordOddity(state, index));
    });
    if (this.fresh) {
      this.fresh = false;
      this.focus.set(0);
    }
    this.focus.sync();
    this.outcome?.setVisible(open && chosen >= 0);
    this.outcome
      ?.put(chosen)
      .put(oddity?.outcomeText ?? "")
      .put(this.changes)
      .sync();
    this.footer?.setVisible(open);
    this.footer
      ?.put(this.device)
      .put(chosen >= 0)
      .put(id)
      .sync();
  }

  private drawSheet(ctx: CanvasRenderingContext2D): void {
    const { oddity } = this.state ?? {};
    if (!oddity) {
      return;
    }
    const { title, body } = ODDITIES[oddity.id];
    drawPaperPanel(ctx, 0, 0, SHEET.w, SHEET.h, { key: "oddity", fill: "card" });
    drawArt(ctx, "icon/oddity", 66, 62, 1.5);
    drawPaperText(ctx, title, 122, 42, { size: 34, ink: "ink", bold: true, maxWidth: 740 });
    drawPaperText(ctx, body, 122, 86, { size: 24, ink: "ink", maxWidth: 740 });
  }

  private drawOption(ctx: CanvasRenderingContext2D, index: number, focused: boolean): void {
    const { state } = this;
    const oddity = state?.oddity;
    const option = oddity ? ODDITIES[oddity.id].options[index] : undefined;
    if (!state || !option) {
      return;
    }
    const w = SHEET.w - 60;
    const affordable = canAffordOddity(state, index);
    drawPaperPanel(ctx, 0, 0, w, ROW_H, {
      key: `oddity-${String(index)}`,
      fill: focused ? "cream" : "straw",
      focused,
      dashed: !affordable,
    });
    drawPaperText(ctx, option.label, 22, 27, { size: 27, ink: "ink", bold: true, maxWidth: 560 });
    drawPaperText(ctx, option.stakes, 22, 60, { size: 23, ink: "ink", maxWidth: 580 });
    const odds =
      option.odds < 1
        ? `${String(Math.round(option.odds * 100))}% / ${String(Math.round((1 - option.odds) * 100))}%`
        : option.free
          ? "Free"
          : "Certain";
    drawPaperText(ctx, odds, w - 22, 27, { size: 27, ink: "ink", bold: true, align: "right" });
    drawPaperText(
      ctx,
      affordable
        ? option.odds < 1
          ? "first, or second"
          : "no luck needed"
        : "You cannot pay that",
      w - 22,
      60,
      { size: 22, ink: affordable ? "ink" : "brick", bold: !affordable, align: "right" },
    );
  }

  private drawOutcome(ctx: CanvasRenderingContext2D): void {
    const { oddity } = this.state ?? {};
    if (!oddity || oddity.chosen < 0) {
      return;
    }
    const w = SHEET.w - 60;
    drawPaperPanel(ctx, 0, 0, w, 196, { key: "oddity-outcome", fill: "cream" });
    const label = ODDITIES[oddity.id].options[oddity.chosen]?.label ?? "";
    drawPaperText(ctx, label, w / 2, 34, { size: 24, ink: "brick", bold: true, align: "center" });
    drawParagraph(ctx, oddity.outcomeText, w / 2, 82, {
      size: 28,
      ink: "ink",
      maxWidth: w - 60,
      maxLines: 2,
      align: "center",
    });
    drawPaperText(
      ctx,
      this.changes.length > 0 ? this.changes : "Nothing changes hands",
      w / 2,
      162,
      {
        size: 26,
        ink: "ink",
        bold: true,
        align: "center",
        maxWidth: w - 60,
      },
    );
  }

  private drawFooter(ctx: CanvasRenderingContext2D): void {
    const { oddity } = this.state ?? {};
    if (!oddity) {
      return;
    }
    const free = ODDITIES[oddity.id].options[0]?.label ?? "";
    const tokens =
      oddity.chosen >= 0
        ? [...menuTokens("choose", this.device), " Carry on"]
        : [
            ...menuTokens("choose", this.device),
            " Choose      ",
            ...promptTokens("back", this.device),
            ` Walk on. That counts as "${free}"`,
          ];
    drawHint(ctx, tokens, SHEET.w / 2, 23, {
      size: 23,
      ink: "cream",
      bold: true,
      align: "center",
      maxWidth: SHEET.w,
    });
  }
}
