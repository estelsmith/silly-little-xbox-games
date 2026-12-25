import { drawArt } from "../art/artRegistry.ts";
import { INK, type InkName } from "../art/palette.ts";
import { drawPaperPanel, drawPaperText } from "../art/paperUi.ts";
import { REGIONS } from "../config.ts";
import type { ChartNode, DeviceKind, GameState, RunState, UiInput } from "../contracts.ts";
import { regionIndex } from "../simulation/duel.ts";
import { forecastNode, NODE_NAMES } from "./forecast.ts";
import type { PaperButton, PaperCard } from "./paperCard.ts";
import { drawHint, menuTokens, promptTokens } from "./prompts.ts";
import { PaperScreen, Z_SCREEN } from "./screen.ts";

const CHOICES = 3;
const CARD_W = 370;
const CARD_GAP = 21;
const CARD_Y = 398;
const CARD_H = 230;
const MAP_W = 1152;
const MAP_H = 216;
const COLUMN = 112;
const PACKET_W = 92;
const PACKET_H = 46;
const TWISTS: readonly string[] = [
  "Calm water. A good place to learn",
  "The sweeping beam helps whoever aims into it",
  "Gusts push shots about. Listen for the bell",
];

/** Middle of a packet on the map. */
function packetSpot(column: number, index: number, count: number): { x: number; y: number } {
  return {
    x: 72 + column * COLUMN,
    y: 129 + (index - (count - 1) / 2) * (PACKET_H + 8),
  };
}

export class ChartScreen extends PaperScreen {
  private readonly choices: PaperButton[] = [];
  private header: PaperCard | null = null;
  private map: PaperCard | null = null;
  private footer: PaperCard | null = null;
  private run: RunState | null = null;
  private device: DeviceKind = "gamepad";
  private fresh = true;

  build(): void {
    this.backdrop(INK.dusk, Z_SCREEN);
    this.header = this.card({
      name: "chart-header",
      x: 64,
      y: 40,
      w: 800,
      h: 56,
      z: Z_SCREEN + 1,
      draw: (ctx) => {
        this.drawHeader(ctx);
      },
    });
    this.map = this.card({
      name: "chart-map",
      x: 64,
      y: 162,
      w: MAP_W,
      h: MAP_H,
      z: Z_SCREEN + 1,
      draw: (ctx) => {
        this.drawMap(ctx);
      },
    });
    for (let i = 0; i < CHOICES; i += 1) {
      this.choices.push(
        this.button(
          {
            name: `chart-choice-${String(i)}`,
            x: 64 + i * (CARD_W + CARD_GAP),
            y: CARD_Y,
            w: CARD_W,
            h: CARD_H,
            z: Z_SCREEN + 2,
            draw: (ctx, focused) => {
              if (this.run) {
                drawChoice(ctx, this.run, i, focused);
              }
            },
          },
          this.focus,
        ),
      );
    }
    this.footer = this.card({
      name: "chart-footer",
      x: 64,
      y: 642,
      w: MAP_W,
      h: 38,
      z: Z_SCREEN + 1,
      draw: (ctx) => {
        const tokens = [
          ...menuTokens("choose", this.device),
          " Set sail      ",
          ...promptTokens("crew", this.device),
          " Meet the crew      Sailing there takes about half a minute",
        ];
        drawHint(ctx, tokens, MAP_W / 2, 19, {
          size: 22,
          ink: "cream",
          align: "center",
          maxWidth: MAP_W,
        });
      },
    });
  }

  override setVisible(visible: boolean): void {
    if (visible && !this.shown) {
      this.fresh = true;
    }
    super.setVisible(visible);
  }

  handleInput(input: Readonly<UiInput>, state: GameState): boolean {
    if (input.tabLeft) {
      this.ui.deps.dispatch({ type: "openOverlay", overlay: "crew" });
      return false;
    }
    const pressed = this.choose(input);
    if (pressed >= 0 && state.run.chart[state.run.columnIndex]?.nodes[pressed]) {
      this.ui.deps.dispatch({ type: "chooseNode", index: pressed });
    }
    return false;
  }

  sync(state: GameState): void {
    const { run } = state;
    this.run = run;
    this.device = this.ui.deps.getDevice();
    const count = run.chart[run.columnIndex]?.nodes.length ?? 0;
    this.header?.setVisible(this.shown);
    this.header?.put(run.columnIndex).put(run.corks).sync();
    this.choices.forEach((choice, index) => {
      choice.setVisible(this.shown && index < count);
      choice.put(run.columnIndex).put(run.crew.length);
    });
    if (this.fresh) {
      this.fresh = false;
      this.focus.set(0);
    }
    this.focus.sync();
    this.map?.setVisible(this.shown);
    this.map?.put(run.columnIndex).put(this.focus.index).put(run.seed).sync();
    this.footer?.setVisible(this.shown);
    this.footer?.put(this.device).sync();
  }

  private drawHeader(ctx: CanvasRenderingContext2D): void {
    const { run } = this;
    if (!run) {
      return;
    }
    drawPaperPanel(ctx, 0, 0, 800, 56, { key: "chart-header", fill: "cream" });
    drawPaperText(ctx, "Where next?", 18, 29, { size: 28, ink: "ink", bold: true });
    drawPaperText(ctx, TWISTS[regionIndex(run)] ?? "", 200, 29, {
      size: 22,
      ink: "ink",
      maxWidth: 470,
    });
    drawArt(ctx, "prop/cork", 706, 28, 0.66);
    drawPaperText(ctx, `x ${String(run.corks)}`, 728, 29, { size: 26, ink: "ink", bold: true });
  }

  private drawMap(ctx: CanvasRenderingContext2D): void {
    const { run } = this;
    if (!run) {
      return;
    }
    drawPaperPanel(ctx, 0, 0, MAP_W, MAP_H, { key: "chart-map", fill: "cream" });
    REGIONS.forEach((region, index) => {
      const x = 16 + index * COLUMN * 3;
      const here = index === regionIndex(run);
      drawPaperPanel(ctx, x, 9, COLUMN * 3 - 8, 32, {
        key: `plot-${region.id}`,
        fill: here ? "straw" : "card",
      });
      drawPaperText(ctx, region.name, x + COLUMN * 1.5 - 4, 26, {
        size: 22,
        ink: "ink",
        bold: here,
        align: "center",
      });
    });
    this.drawWool(ctx, run);
    run.chart.forEach((column, at) => {
      column.nodes.forEach((node, index) => {
        const spot = packetSpot(at, index, column.nodes.length);
        const now = at === run.columnIndex;
        drawPacket(ctx, node, spot.x, spot.y, now, now && index === this.focus.index);
      });
    });
  }

  /** Red wool along the way you came, and a dotted length to where you are pointing. */
  private drawWool(ctx: CanvasRenderingContext2D, run: RunState): void {
    const stops = run.chart.slice(0, run.columnIndex).map((column, at) => {
      const taken = Math.max(
        0,
        column.nodes.findIndex((node) => node.status === "done"),
      );
      return packetSpot(at, taken, column.nodes.length);
    });
    ctx.save();
    ctx.lineJoin = "round";
    ctx.strokeStyle = INK.brick;
    ctx.lineWidth = 5;
    ctx.beginPath();
    stops.forEach(({ x, y }, index) => {
      if (index === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
    const last = stops[stops.length - 1];
    const count = run.chart[run.columnIndex]?.nodes.length ?? 0;
    if (last && count > 0) {
      const next = packetSpot(run.columnIndex, this.focus.index, count);
      ctx.setLineDash([9, 7]);
      ctx.beginPath();
      ctx.moveTo(last.x, last.y);
      ctx.lineTo(next.x, next.y);
      ctx.stroke();
    }
    ctx.restore();
  }
}

function drawPacket(
  ctx: CanvasRenderingContext2D,
  node: ChartNode,
  x: number,
  y: number,
  now: boolean,
  pointed: boolean,
): void {
  const gone = node.status === "passed";
  ctx.save();
  if (gone) {
    ctx.globalAlpha = 0.4;
  }
  const fill: InkName = pointed
    ? "mustard"
    : now
      ? "straw"
      : node.status === "done"
        ? "foam"
        : "card";
  drawPaperPanel(ctx, x - PACKET_W / 2, y - PACKET_H / 2, PACKET_W, PACKET_H, {
    key: node.id,
    fill,
  });
  const thorny = node.danger > 0 && node.kind !== "oddity";
  drawArt(ctx, `icon/${node.kind}`, thorny ? x - 24 : x, y, 0.76);
  if (thorny) {
    for (let i = 0; i < node.danger; i += 1) {
      drawArt(ctx, "icon/thorn", x + 8 + i * 13, y, 0.42);
    }
  }
  if (node.status === "done") {
    drawArt(ctx, "icon/tick", x + 38, y - 18, 0.56);
  }
  ctx.restore();
}

function drawChoice(
  ctx: CanvasRenderingContext2D,
  run: RunState,
  index: number,
  focused: boolean,
): void {
  const node = run.chart[run.columnIndex]?.nodes[index];
  const forecast = forecastNode(run, run.columnIndex, index);
  if (!node || !forecast) {
    return;
  }
  drawPaperPanel(ctx, 0, 0, CARD_W, CARD_H, {
    key: `choice-${String(index)}`,
    fill: focused ? "cream" : "card",
    focused,
  });
  drawArt(ctx, `icon/${node.kind}`, 36, 32, 0.9);
  drawPaperText(ctx, NODE_NAMES[node.kind], 66, 32, { size: 24, ink: "ink", bold: true });
  if (node.danger > 0 && node.kind !== "oddity") {
    drawPaperText(ctx, "Danger", 262, 32, { size: 22, ink: "ink", align: "right" });
    for (let i = 0; i < node.danger; i += 1) {
      drawArt(ctx, "icon/thorn", 282 + i * 28, 31, 0.6);
    }
  }
  drawPaperText(ctx, forecast.title, 18, 72, {
    size: 26,
    ink: "ink",
    bold: true,
    maxWidth: CARD_W - 36,
  });
  const line = { size: 22, maxWidth: CARD_W - 60 } as const;
  forecast.risk.forEach((text, at) => {
    drawPaperText(ctx, text, 44, 108 + at * 27, { ...line, ink: "brick", bold: true });
  });
  forecast.reward.forEach((text, at) => {
    drawPaperText(ctx, text, 44, 171 + at * 27, { ...line, ink: "ink" });
  });
  drawArt(ctx, node.kind === "harbour" ? "icon/pips" : "icon/thorn", 24, 121, 0.52);
  drawArt(ctx, "icon/tick", 24, 184, 0.52);
}
