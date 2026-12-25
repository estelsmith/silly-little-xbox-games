/** The brawl and the dig: short, timed, and with something to lose. */
import { drawArt } from "../art/artRegistry.ts";
import { INK } from "../art/palette.ts";
import { drawPaperPanel, drawPaperText } from "../art/paperUi.ts";
import {
  BRAWL_LOOT_BONUS,
  BRAWL_LOSS_WATER,
  BRAWL_SEC,
  CAPTAIN_GRIT,
  DIG_BELL_SEC,
  DIG_SEC,
  HEAVY_CHARGE_SEC,
} from "../config.ts";
import type { BrawlState, DeviceKind, GameState } from "../contracts.ts";
import { countStanding } from "../simulation/brawl.ts";
import { chestWorth } from "../simulation/dig.ts";
import { clockText } from "./forecast.ts";
import { drawPromptRows, PROMPT_W } from "./hud.ts";
import type { PaperBar, PaperCard } from "./paperCard.ts";
import { pickPrompts, type PromptPair } from "./playPrompts.ts";
import { PaperLayer, Z_HUD } from "./screen.ts";

const HURRY_SEC = 10;
/** Slim enough to clear the hint banner, and high enough to clear the island. */
const SACK_W = 216;
const SACK_H = 172;
/** Room for both prompts in one row. */
const PROMPTS_W = PROMPT_W * 2 + 12;

function captainGrit(brawl: BrawlState): number {
  for (const fighter of brawl.fighters) {
    if (fighter.isCaptain) {
      return Math.max(0, fighter.hp);
    }
  }
  return 0;
}

export class ShoreHud extends PaperLayer {
  private readonly prompts: PromptPair = { first: "none", second: "none" };
  private state: GameState | null = null;
  private device: DeviceKind = "gamepad";
  private clock: PaperCard | null = null;
  private clockFill: PaperBar | null = null;
  private sack: PaperCard | null = null;
  private meter: PaperCard | null = null;
  private meterFill: PaperBar | null = null;
  private effort: PaperCard | null = null;
  private effortFill: PaperBar | null = null;
  private stakes: PaperCard | null = null;
  private promptCard: PaperCard | null = null;

  build(): void {
    this.clock = this.card({
      name: "clock",
      x: 500,
      y: 40,
      w: 380,
      h: 80,
      z: Z_HUD,
      draw: (ctx) => {
        this.drawClock(ctx);
      },
    });
    this.clockFill = this.bar({
      name: "clock-fill",
      x: 516,
      y: 99,
      w: 348,
      h: 11,
      z: Z_HUD + 1,
      ink: "teal",
    });
    this.sack = this.card({
      name: "sack",
      x: 64,
      y: 144,
      w: SACK_W,
      h: SACK_H,
      z: Z_HUD,
      draw: (ctx) => {
        this.drawSack(ctx);
      },
    });
    this.meter = this.card({
      name: "grit",
      x: 64,
      y: 572,
      w: 260,
      h: 108,
      z: Z_HUD,
      draw: (ctx) => {
        drawPaperPanel(ctx, 0, 0, 260, 108, { key: "grit", fill: "card" });
        const { brawl } = this.state ?? {};
        drawPaperText(ctx, "Captain", 16, 30, { size: 24, ink: "ink", bold: true });
        drawPaperText(ctx, String(Math.ceil(brawl ? captainGrit(brawl) : 0)), 244, 30, {
          size: 32,
          ink: "ink",
          bold: true,
          align: "right",
        });
        ctx.fillStyle = INK.ink;
        ctx.fillRect(14, 62, 232, 28);
      },
    });
    this.meterFill = this.bar({
      name: "grit-fill",
      x: 81,
      y: 637,
      w: 226,
      h: 22,
      z: Z_HUD + 1,
      ink: "teal",
    });
    this.effort = this.card({
      name: "effort",
      x: 590,
      y: 628,
      w: 280,
      h: 52,
      z: Z_HUD,
      draw: (ctx) => {
        drawPaperPanel(ctx, 0, 0, 280, 52, { key: "effort", fill: "card" });
        drawPaperText(ctx, "Winding up", 14, 27, { size: 22, ink: "ink", bold: true });
        ctx.fillStyle = INK.ink;
        ctx.fillRect(146, 15, 120, 22);
      },
    });
    this.effortFill = this.bar({
      name: "effort-fill",
      x: 739,
      y: 646,
      w: 114,
      h: 16,
      z: Z_HUD + 1,
      ink: "mustard",
    });
    this.stakes = this.card({
      name: "stakes",
      x: 344,
      y: 572,
      w: 526,
      h: 46,
      z: Z_HUD,
      draw: (ctx) => {
        drawPaperPanel(ctx, 0, 0, 526, 46, { key: "stakes", fill: "card" });
        const win = `Win: +${String(BRAWL_LOOT_BONUS * 100)}% loot`;
        const lose = `Lose: +${String(BRAWL_LOSS_WATER)} Water, fight on`;
        drawPaperText(ctx, win, 16, 24, { size: 22, ink: "ink", bold: true });
        drawPaperText(ctx, lose, 510, 24, { size: 22, ink: "brick", bold: true, align: "right" });
      },
    });
    this.promptCard = this.card({
      name: "shore-prompts",
      x: 1216 - PROMPTS_W,
      y: 568,
      w: PROMPTS_W,
      h: 112,
      z: Z_HUD,
      draw: (ctx) => {
        // The beach comes down to y 600, so a dig keeps everything below that.
        const ashore = this.state?.phase === "dig";
        drawPromptRows(ctx, this.prompts, this.device, 0, PROMPTS_W, ashore);
      },
    });
  }

  sync(state: GameState): void {
    this.state = state;
    this.device = this.ui.deps.getDevice();
    const brawl = this.shown ? state.brawl : null;
    const dig = this.shown ? state.dig : null;
    const running = brawl ?? dig;

    this.clock?.setVisible(running !== null);
    this.clockFill?.setVisible(running !== null);
    if (running) {
      const hurry = running.remainingSec <= (dig ? DIG_BELL_SEC : HURRY_SEC);
      this.clock?.put(Math.ceil(running.remainingSec)).put(hurry);
      if (brawl) {
        this.clock?.put(countStanding(brawl, "ours")).put(countStanding(brawl, "theirs"));
      }
      this.clock?.sync();
      this.clockFill?.setRatio(running.remainingSec / (dig ? DIG_SEC : BRAWL_SEC));
      this.clockFill?.setInk(hurry ? "coral" : "teal");
    }

    this.sack?.setVisible(dig !== null);
    this.sack
      ?.put(dig?.carried ?? 0)
      .put(dig?.banked ?? 0)
      .sync();

    const grit = brawl ? captainGrit(brawl) : 0;
    this.meter?.setVisible(brawl !== null);
    this.meterFill?.setVisible(brawl !== null);
    this.stakes?.setVisible(brawl !== null);
    this.stakes?.sync();
    this.meter?.put(Math.ceil(grit)).sync();
    this.meterFill?.setRatio(grit / CAPTAIN_GRIT);
    this.meterFill?.setInk(grit < CAPTAIN_GRIT * 0.35 ? "coral" : "teal");

    const effort = brawl ? brawl.chargeSec / HEAVY_CHARGE_SEC : 0;
    this.effort?.setVisible(effort > 0);
    this.effortFill?.setVisible(effort > 0);
    this.effort?.sync();
    this.effortFill?.setRatio(effort);
    this.effortFill?.setInk(effort >= 1 ? "coral" : "mustard");

    pickPrompts(state, this.prompts);
    this.promptCard?.setVisible(running !== null && this.prompts.first !== "none");
    this.promptCard
      ?.put(this.prompts.first)
      .put(this.prompts.second)
      .put(this.device)
      .put(state.phase)
      .sync();
  }

  private drawClock(ctx: CanvasRenderingContext2D): void {
    const { brawl, dig } = this.state ?? {};
    const running = brawl ?? dig;
    if (!running) {
      return;
    }
    const hurry = running.remainingSec <= (dig ? DIG_BELL_SEC : HURRY_SEC);
    drawPaperPanel(ctx, 0, 0, 380, 80, { key: "clock", fill: hurry ? "coral" : "card" });
    const clock = { size: 32, ink: "ink", bold: true, align: "center" } as const;
    const side = { size: 24, ink: "ink", bold: true } as const;
    if (brawl) {
      drawPaperText(ctx, `Us ${String(countStanding(brawl, "ours"))}`, 18, 30, side);
      drawPaperText(ctx, clockText(running.remainingSec), 190, 30, clock);
      drawPaperText(ctx, `Them ${String(countStanding(brawl, "theirs"))}`, 362, 30, {
        ...side,
        align: "right",
      });
    } else {
      drawPaperText(ctx, "The tide is back in", 18, 30, { ...side, size: 23, maxWidth: 250 });
      drawPaperText(ctx, clockText(running.remainingSec), 362, 30, { ...clock, align: "right" });
    }
    ctx.fillStyle = INK.ink;
    ctx.fillRect(13, 56, 354, 17);
  }

  private drawSack(ctx: CanvasRenderingContext2D): void {
    const { state } = this;
    const dig = state?.dig;
    if (!state || !dig) {
      return;
    }
    drawPaperPanel(ctx, 0, 0, SACK_W, SACK_H, { key: "sack", fill: "card" });
    const bold = { size: 24, ink: "ink", bold: true } as const;
    drawArt(ctx, "prop/chest", 34, 40, 0.68);
    drawPaperText(ctx, `Carrying ${String(dig.carried)}`, 66, 26, bold);
    drawPaperText(ctx, `Safe ${String(dig.banked)}`, 66, 54, bold);
    const { pips, scrap, grub } = chestWorth(state.run);
    // What each chest is worth, in the purse's own pictures.
    (
      [
        ["icon/pips", pips],
        ["icon/scrap", scrap],
        ["icon/grub", grub],
      ] as const
    ).forEach(([icon, amount], index) => {
      const x = 24 + index * 66;
      drawArt(ctx, icon, x, 88, 0.56);
      drawPaperText(ctx, String(amount), x + 15, 89, { size: 22, ink: "ink", bold: true });
    });
    const small = { size: 22, ink: "ink", maxWidth: SACK_W - 28 } as const;
    drawPaperText(ctx, "Tide keeps half", 14, 119, { ...small, ink: "brick", bold: true });
    const load = dig.carried > 0 ? "Heavy: slow feet" : "Sack is empty";
    drawPaperText(ctx, load, 14, 148, small);
  }
}
