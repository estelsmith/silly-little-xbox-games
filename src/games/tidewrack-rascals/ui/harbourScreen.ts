import { drawArt } from "../art/artRegistry.ts";
import { INK } from "../art/palette.ts";
import { drawPaperPanel, drawPaperText } from "../art/paperUi.ts";
import {
  CHEER_FULL_PAY,
  CHEER_SHORT_PAY,
  GRUB_PRICE,
  HP_PER_SCRAP,
  MAX_CREW,
  TRADE_PIPS,
  TRADE_PIPS_GIVES_SCRAP,
  TRADE_SCRAP,
  TRADE_SCRAP_GIVES_PIPS,
} from "../config.ts";
import type {
  DeviceKind,
  GameCommand,
  GameState,
  HarbourState,
  IconId,
  UiInput,
} from "../contracts.ts";
import { TRAIT_TEXT } from "../simulation/crew.ts";
import { regionSpec } from "../simulation/duel.ts";
import { repairCost } from "../simulation/economy.ts";
import { ensureSeaworthy, raftStats } from "../simulation/raft.ts";
import { knackText, plural, signed, SPECIES_NAMES, wageFor } from "./forecast.ts";
import { FocusGroup, type PaperCard } from "./paperCard.ts";
import { drawHint, drawParagraph, menuTokens, promptTokens } from "./prompts.ts";
import { PaperScreen, Z_SCREEN } from "./screen.ts";

export type StallId = "pay" | "hire" | "junk" | "larder" | "cast";

interface Stall {
  readonly id: StallId;
  readonly name: string;
  readonly icon: IconId;
}

const STALLS: readonly Stall[] = [
  { id: "pay", name: "Share-out", icon: "pips" },
  { id: "hire", name: "Hiring Bench", icon: "berth" },
  { id: "junk", name: "Junk Pile", icon: "scrap" },
  { id: "larder", name: "Larder", icon: "grub" },
  { id: "cast", name: "Cast Off", icon: "sails" },
];
const LARDER = 3;
const CAST = 4;
const STALL_W = 218;
const STALL_H = 100;
const PANEL = { x: 150, y: 164, w: 980, h: 398 } as const;
const BULK_GRUB = 5;

interface Deal {
  readonly name: string;
  readonly icon: IconId;
  readonly command: GameCommand;
}

const LARDER_DEALS: readonly Deal[] = [
  { name: "Buy 1 grub", icon: "grub", command: { type: "buyGrub", amount: 1 } },
  {
    name: `Buy ${String(BULK_GRUB)} grub`,
    icon: "grub",
    command: { type: "buyGrub", amount: BULK_GRUB },
  },
  { name: "Buy scrap", icon: "scrap", command: { type: "trade", direction: "pipsToScrap" } },
  { name: "Sell scrap", icon: "pips", command: { type: "trade", direction: "scrapToPips" } },
  { name: "Mend the raft", icon: "patch", command: { type: "repairAll" } },
];
const MEND = 4;

function isFirstQuay(state: GameState): boolean {
  const { run } = state;
  return run.columnIndex === 0 && run.tally.corksSpent === 0;
}

function hasRoom(state: GameState): boolean {
  const { run } = state;
  return run.crew.length < Math.min(MAX_CREW, raftStats(run.raft).berths);
}

export class HarbourScreen extends PaperScreen {
  private open: StallId | null = null;
  /** The visit this screen last opened for. Each harbour call makes a new one. */
  private visit: HarbourState | null = null;
  private state: GameState | null = null;
  private device: DeviceKind = "gamepad";
  private header: PaperCard | null = null;
  private panel: PaperCard | null = null;
  private readonly pay = new FocusGroup();
  private readonly bench = new FocusGroup();
  private readonly larder = new FocusGroup();

  build(): void {
    this.header = this.card({
      name: "harbour-header",
      x: 64,
      y: 40,
      w: 800,
      h: 56,
      z: Z_SCREEN,
      draw: (ctx) => {
        this.drawHeader(ctx);
      },
    });
    STALLS.forEach((stall, index) => {
      this.button(
        {
          name: `stall-${stall.id}`,
          x: 64 + index * (STALL_W + 15.5),
          y: 580,
          w: STALL_W,
          h: STALL_H,
          z: Z_SCREEN + 1,
          draw: (ctx, focused) => {
            this.drawStall(ctx, stall, focused);
          },
        },
        this.focus,
      );
    });
    this.panel = this.card({
      name: "harbour-panel",
      ...PANEL,
      z: Z_SCREEN + 2,
      draw: (ctx) => {
        this.drawPanel(ctx);
      },
    });
    this.buildPay();
    this.buildBench();
    this.buildLarder();
  }

  private buildPay(): void {
    for (const full of [true, false]) {
      this.button(
        {
          name: full ? "pay-full" : "pay-short",
          x: PANEL.x + 40 + (full ? 0 : 460),
          y: PANEL.y + 122,
          w: 440,
          h: 178,
          z: Z_SCREEN + 3,
          draw: (ctx, focused) => {
            this.drawPay(ctx, full, focused);
          },
        },
        this.pay,
      );
    }
  }

  private buildBench(): void {
    for (let i = 0; i < 3; i += 1) {
      this.button(
        {
          name: `candidate-${String(i)}`,
          x: PANEL.x + 25 + i * 315,
          y: PANEL.y + 66,
          w: 300,
          h: 268,
          z: Z_SCREEN + 3,
          draw: (ctx, focused) => {
            this.drawCandidate(ctx, i, focused);
          },
        },
        this.bench,
      );
    }
  }

  private buildLarder(): void {
    LARDER_DEALS.forEach((deal, index) => {
      this.button(
        {
          name: `deal-${String(index)}`,
          x: PANEL.x + 30,
          y: PANEL.y + 68 + index * 54,
          w: PANEL.w - 60,
          h: 48,
          z: Z_SCREEN + 3,
          draw: (ctx, focused) => {
            this.drawDeal(ctx, deal, index, focused);
          },
        },
        this.larder,
      );
    });
  }

  get hasOpenStall(): boolean {
    return this.open !== null;
  }

  /** Points at a stall, or at something on the open stall's counter. */
  override setFocus(index: number): void {
    (this.counter() ?? this.focus).set(index);
  }

  override getFocus(): number {
    return (this.counter() ?? this.focus).index;
  }

  /** For the debug panel: opens or closes a stall without spending anything. */
  openStall(id: StallId | null): void {
    this.open = id === "junk" || id === "cast" ? null : id;
    if (id) {
      this.focus.set(STALLS.findIndex((stall) => stall.id === id));
    }
  }

  private counter(): FocusGroup | null {
    switch (this.open) {
      case "pay":
        return this.pay;
      case "hire":
        return this.bench;
      case "larder":
        return this.larder;
      default:
        return null;
    }
  }

  handleInput(input: Readonly<UiInput>, state: GameState): boolean {
    const { deps } = this.ui;
    const { harbour } = state;
    if (!harbour) {
      return false;
    }
    if (input.tabLeft) {
      deps.dispatch({ type: "openOverlay", overlay: "crew" });
      return false;
    }
    const counter = this.counter();
    if (!counter) {
      this.walkUp(this.choose(input), state);
      return false;
    }
    if (input.cancel) {
      this.open = null;
      deps.uiSounds?.playBack();
      return true;
    }
    // The stalls stay clickable behind an open counter.
    const other = this.focus.clicked();
    if (other >= 0) {
      this.open = null;
      this.walkUp(other, state);
      return false;
    }
    const pressed = this.choose(input, counter);
    if (pressed >= 0) {
      this.trade(pressed);
    }
    return false;
  }

  private walkUp(index: number, state: GameState): void {
    const stall = STALLS[index];
    const { harbour } = state;
    if (!stall || !harbour) {
      return;
    }
    const { deps } = this.ui;
    if (stall.id === "cast") {
      if (!deps.dispatch({ type: "castOff" }) && harbour.shareOut === "due") {
        this.focus.set(0);
      }
    } else if (stall.id === "junk") {
      deps.dispatch({ type: "openOverlay", overlay: "build" });
    } else if (
      stall.id === "pay"
        ? harbour.shareOut === "due"
        : stall.id === "larder" || harbour.candidates.length > 0
    ) {
      this.open = stall.id;
    } else {
      // Refused, but out loud: a stall that ignores you looks broken.
      deps.dispatch(
        stall.id === "pay" ? { type: "payCrew", full: true } : { type: "hire", index: 0 },
      );
    }
  }

  private trade(index: number): void {
    const { deps } = this.ui;
    if (this.open === "pay") {
      if (deps.dispatch({ type: "payCrew", full: index === 0 })) {
        this.open = null;
        this.focus.set(1);
      }
    } else if (this.open === "hire") {
      deps.dispatch({ type: "hire", index });
    } else {
      const deal = LARDER_DEALS[index];
      if (deal) {
        deps.dispatch(deal.command);
      }
    }
  }

  sync(state: GameState): void {
    const { harbour, run } = state;
    this.state = state;
    this.device = this.ui.deps.getDevice();
    if (!harbour) {
      return;
    }
    const room = hasRoom(state);
    const cost = repairCost(run.raft);
    let waiting = 0;
    for (const candidate of harbour.candidates) {
      waiting += Number(!candidate.hired);
    }
    this.header?.setVisible(this.shown);
    this.header?.put(harbour.region).put(harbour.washedUp).put(this.device).put(run.corks).sync();
    for (const button of this.focus.buttons) {
      button.setVisible(this.shown);
      button
        .put(harbour.shareOut)
        .put(run.crew.length)
        .put(run.pips)
        .put(room)
        .put(cost)
        .put(run.raft.parts.length)
        .put(waiting);
    }
    if (this.visit !== harbour && this.shown) {
      this.visit = harbour;
      this.arrive(state, cost);
    }
    if (this.open === "pay" && harbour.shareOut !== "due") {
      this.open = null;
    }
    for (const button of this.focus.buttons) {
      button.put(this.open);
    }
    this.focus.sync(this.open === null);
    const open = this.shown ? this.open : null;
    this.panel?.setVisible(open !== null);
    this.panel
      ?.put(open)
      .put(run.crew.length)
      .put(run.pips)
      .put(run.scrap)
      .put(room)
      .put(harbour.shareOut)
      .put(cost)
      .put(this.device)
      .sync();
    this.syncCounter(this.pay, open === "pay", state, room, cost);
    this.syncCounter(this.bench, open === "hire", state, room, cost);
    this.syncCounter(this.larder, open === "larder", state, room, cost);
  }

  /** Opens the share-out by itself, because nothing else works until it is settled. */
  private arrive(state: GameState, cost: number): void {
    const { harbour, run } = state;
    this.open = harbour?.shareOut === "due" ? "pay" : null;
    this.pay.set(0);
    if (this.open) {
      this.focus.set(0);
    } else {
      this.focus.set(cost > 0 && run.scrap > 0 && !isFirstQuay(state) ? LARDER : CAST);
    }
  }

  private syncCounter(
    group: FocusGroup,
    visible: boolean,
    state: GameState,
    room: boolean,
    cost: number,
  ): void {
    const { run, harbour } = state;
    group.buttons.forEach((button, index) => {
      const candidate = harbour?.candidates[index];
      button.setVisible(visible && (group !== this.bench || candidate !== undefined));
      button.put(run.pips).put(run.scrap).put(run.crew.length).put(cost);
      button
        .put(candidate?.hired ?? null)
        .put(candidate?.free ?? null)
        .put(room);
    });
    group.sync();
  }

  private drawHeader(ctx: CanvasRenderingContext2D): void {
    const { state } = this;
    if (!state?.harbour) {
      return;
    }
    const { washedUp } = state.harbour;
    drawPaperPanel(ctx, 0, 0, 800, 56, { key: "harbour-header", fill: "cream" });
    const place = isFirstQuay(state)
      ? "The Slipway"
      : washedUp
        ? "Washed Ashore"
        : regionSpec(state.run).harbour;
    drawPaperText(ctx, place, 18, 29, { size: 28, ink: "ink", bold: true, maxWidth: 240 });
    const tokens = [
      ...menuTokens("choose", this.device),
      " Visit   ",
      ...promptTokens("crew", this.device),
      " Crew   ",
      `Corks ${String(state.run.corks)}`,
    ];
    drawHint(ctx, tokens, 782, 29, {
      size: 23,
      ink: "ink",
      bold: true,
      align: "right",
      maxWidth: 500,
    });
  }

  private stallNote(id: StallId): string {
    const { state } = this;
    const { harbour, run } = state ?? {};
    if (!state || !harbour || !run) {
      return "";
    }
    const due = harbour.shareOut === "due";
    switch (id) {
      case "pay":
        return due
          ? `${plural(wageFor(run).full, "pip")} due`
          : harbour.washedUp
            ? "Nothing due"
            : "All settled";
      case "hire": {
        const waiting = harbour.candidates.filter((candidate) => !candidate.hired).length;
        return waiting === 0
          ? "Nobody waiting"
          : due
            ? "After the pay"
            : hasRoom(state)
              ? `${String(waiting)} waiting`
              : "No berth free";
      }
      case "junk":
        return "Build your raft";
      case "larder": {
        const cost = repairCost(run.raft);
        return cost > 0 ? `Mending: ${String(cost)} scrap` : "Grub and swaps";
      }
      case "cast":
        if (due) {
          return "After the pay";
        }
        // Casting off never refuses: whatever the raft lacks is fitted for nothing.
        if (ensureSeaworthy(structuredClone(run.raft)).length > 0) {
          return "Gaps filled free";
        }
        return isFirstQuay(state) ? "Off we go" : "To the chart";
    }
  }

  private drawStall(ctx: CanvasRenderingContext2D, stall: Stall, focused: boolean): void {
    const { harbour } = this.state ?? {};
    const urgent = stall.id === "pay" && harbour?.shareOut === "due";
    drawPaperPanel(ctx, 0, 0, STALL_W, STALL_H, {
      key: `stall-${stall.id}`,
      fill: stall.id === this.open ? "mustard" : urgent ? "straw" : focused ? "cream" : "card",
      focused,
    });
    drawArt(ctx, `icon/${stall.icon}`, 34, 34, 0.94);
    drawPaperText(ctx, stall.name, 64, 35, {
      size: 25,
      ink: "ink",
      bold: true,
      maxWidth: STALL_W - 76,
    });
    drawPaperText(ctx, this.stallNote(stall.id), STALL_W / 2, 76, {
      size: 22,
      ink: urgent && stall.id !== this.open ? "brick" : "ink",
      bold: urgent,
      align: "center",
      maxWidth: STALL_W - 20,
    });
  }

  private drawPanel(ctx: CanvasRenderingContext2D): void {
    const { state, open } = this;
    if (!state || !open) {
      return;
    }
    const { run, harbour } = state;
    drawPaperPanel(ctx, 0, 0, PANEL.w, PANEL.h, { key: `panel-${open}`, fill: "card" });
    const stall = STALLS.find(({ id }) => id === open);
    drawPaperText(ctx, stall?.name ?? "", 30, 33, { size: 30, ink: "ink", bold: true });
    drawHint(ctx, [...menuTokens("close", this.device), " Step away"], PANEL.w - 30, 33, {
      size: 23,
      ink: "ink",
      bold: true,
      align: "right",
    });
    const foot = { size: 23, ink: "ink", align: "center", maxWidth: PANEL.w - 60 } as const;
    const footY = PANEL.h - 32;
    if (open === "pay") {
      drawPaperText(
        ctx,
        `${plural(run.crew.length, "hopeful face")} and one hat. You are holding ${plural(run.pips, "pip")}.`,
        30,
        79,
        { size: 24, ink: "ink", maxWidth: PANEL.w - 60 },
      );
      drawPaperText(
        ctx,
        "Nobody joins and nobody sails until this is settled.",
        PANEL.w / 2,
        footY,
        foot,
      );
    } else if (open === "hire") {
      const { berths } = raftStats(run.raft);
      const due = harbour?.shareOut === "due";
      const text = due
        ? "Settle the share-out first, then hire."
        : run.crew.length >= MAX_CREW
          ? "Five crew is as many as will fit."
          : hasRoom(state)
            ? `Berths taken: ${String(run.crew.length)} of ${String(berths)}. New crew cost their share at every harbour.`
            : `All ${String(berths)} berths are taken. A Wardrobe from the Junk Pile sleeps one more.`;
      drawPaperText(ctx, text, PANEL.w / 2, footY, foot);
    } else {
      const cost = repairCost(run.raft);
      const text =
        cost > run.scrap && run.scrap > 0
          ? `Full repairs need ${String(cost)} scrap. Yours mends holes first, then the worst of it.`
          : `Mending costs 1 scrap for every ${String(HP_PER_SCRAP)} points of damage.`;
      drawPaperText(ctx, text, PANEL.w / 2, footY, foot);
    }
  }

  private drawPay(ctx: CanvasRenderingContext2D, full: boolean, focused: boolean): void {
    const { run } = this.state ?? {};
    if (!run) {
      return;
    }
    const wage = wageFor(run);
    const price = full ? wage.full : wage.short;
    const affordable = price <= run.pips;
    drawPaperPanel(ctx, 0, 0, 440, 178, {
      key: full ? "pay-full" : "pay-short",
      fill: focused ? "cream" : "straw",
      focused,
      dashed: !affordable,
    });
    const middle = { ink: "ink", bold: true, align: "center", maxWidth: 400 } as const;
    drawPaperText(ctx, full ? "Pay in full" : "Pay half and look sorry", 220, 34, {
      ...middle,
      size: 28,
    });
    drawArt(ctx, "icon/pips", 172, 86, 0.9);
    drawPaperText(ctx, `-${String(price)}`, 206, 87, { size: 34, ink: "ink", bold: true });
    const cheer = full ? CHEER_FULL_PAY : CHEER_SHORT_PAY;
    drawPaperText(ctx, affordable ? `${signed(cheer)} Cheer each` : "Not enough pips", 220, 140, {
      ...middle,
      size: 25,
      ink: full && affordable ? "ink" : "brick",
    });
  }

  private drawCandidate(ctx: CanvasRenderingContext2D, index: number, focused: boolean): void {
    const { state } = this;
    const candidate = state?.harbour?.candidates[index];
    if (!state || !candidate) {
      return;
    }
    const { hired, free, price } = candidate;
    const snag = !hasRoom(state) ? "No berth" : free || state.run.pips >= price ? "" : "Too dear";
    drawPaperPanel(ctx, 0, 0, 300, 268, {
      key: `candidate-${String(index)}`,
      fill: hired ? "foam" : focused ? "cream" : "straw",
      focused,
      dashed: !hired && snag.length > 0,
    });
    drawArt(ctx, `face/${candidate.species}/fine`, 52, 48, 1.2);
    drawPaperText(ctx, candidate.name, 98, 32, { size: 25, ink: "ink", bold: true, maxWidth: 188 });
    drawPaperText(ctx, SPECIES_NAMES[candidate.species], 98, 62, { size: 22, ink: "ink" });
    drawPaperText(ctx, knackText(candidate.species), 18, 104, {
      size: 23,
      ink: "ink",
      bold: true,
      maxWidth: 264,
    });
    ctx.fillStyle = INK.ink;
    ctx.fillRect(18, 122, 264, 2);
    const trait = TRAIT_TEXT[candidate.trait];
    drawParagraph(ctx, trait.name, 18, 144, {
      size: 22,
      ink: "brick",
      bold: true,
      maxWidth: 264,
      maxLines: 1,
    });
    drawParagraph(ctx, trait.effect, 18, 173, { size: 22, ink: "ink", maxWidth: 264, maxLines: 2 });
    if (hired) {
      drawPaperText(ctx, "Aboard!", 150, 240, {
        size: 27,
        ink: "ink",
        bold: true,
        align: "center",
      });
    } else if (free) {
      const text = snag.length > 0 ? "Free, but no berth" : "Free to hire";
      drawPaperText(ctx, text, 150, 240, { size: 25, ink: "ink", bold: true, align: "center" });
    } else {
      drawArt(ctx, "icon/pips", 36, 239, 0.76);
      drawPaperText(ctx, `-${String(price)}`, 62, 240, { size: 28, ink: "ink", bold: true });
      if (snag.length > 0) {
        drawPaperText(ctx, snag, 282, 240, {
          size: 23,
          ink: "brick",
          bold: true,
          align: "right",
        });
      }
    }
  }

  private dealTerms(index: number): {
    readonly get: string;
    readonly cost: string;
    readonly ok: boolean;
  } {
    const { run } = this.state ?? {};
    if (!run) {
      return { get: "", cost: "", ok: false };
    }
    switch (index) {
      case 0:
        return { get: "+1 grub", cost: `-${String(GRUB_PRICE)} pips`, ok: run.pips >= GRUB_PRICE };
      case 1: {
        const price = GRUB_PRICE * BULK_GRUB;
        return {
          get: `+${String(BULK_GRUB)} grub`,
          cost: `-${String(price)} pips`,
          ok: run.pips >= price,
        };
      }
      case 2:
        return {
          get: `+${String(TRADE_PIPS_GIVES_SCRAP)} scrap`,
          cost: `-${String(TRADE_PIPS)} pips`,
          ok: run.pips >= TRADE_PIPS,
        };
      case 3:
        return {
          get: `+${String(TRADE_SCRAP_GIVES_PIPS)} pips`,
          cost: `-${String(TRADE_SCRAP)} scrap`,
          ok: run.scrap >= TRADE_SCRAP,
        };
      default: {
        const cost = repairCost(run.raft);
        const paid = Math.min(cost, run.scrap);
        return {
          get: cost === 0 ? "Not a scratch" : paid < cost ? "Part of the way" : "Good as new",
          cost: cost === 0 ? "" : `-${String(Math.max(1, paid))} scrap`,
          ok: cost > 0 && run.scrap > 0,
        };
      }
    }
  }

  private drawDeal(
    ctx: CanvasRenderingContext2D,
    deal: Deal,
    index: number,
    focused: boolean,
  ): void {
    const w = PANEL.w - 60;
    const { get, cost, ok } = this.dealTerms(index);
    drawPaperPanel(ctx, 0, 0, w, 48, {
      key: `deal-${String(index)}`,
      fill: focused ? "cream" : "straw",
      focused,
      dashed: !ok,
    });
    drawArt(ctx, `icon/${deal.icon}`, 32, 24, 0.74);
    drawPaperText(ctx, deal.name, 62, 25, { size: 25, ink: "ink", bold: true });
    drawPaperText(ctx, get, 400, 25, { size: 24, ink: "ink", bold: index !== MEND || ok });
    drawPaperText(ctx, cost, w - 20, 25, {
      size: 24,
      ink: ok ? "ink" : "brick",
      bold: true,
      align: "right",
    });
    if (!ok && index !== MEND) {
      drawPaperText(ctx, "Cannot pay", 690, 25, { size: 22, ink: "brick", align: "center" });
    }
  }
}
