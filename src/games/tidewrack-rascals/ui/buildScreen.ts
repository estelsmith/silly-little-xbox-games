import { drawArt, artInfo } from "../art/artRegistry.ts";
import { INK } from "../art/palette.ts";
import { drawPaperPanel, drawPaperText } from "../art/paperUi.ts";
import { PARTS, PART_ORDER } from "../config.ts";
import {
  CELL,
  type CommandProblem,
  type DeviceKind,
  type GameCommand,
  type GameState,
  GRID_COLS,
  GRID_ROWS,
  type IconId,
  type PartKind,
  type PlacedPart,
  RAFT_BASE_Y,
  type UiInput,
} from "../contracts.ts";
import { refundFor, suggestedPart } from "../simulation/economy.ts";
import { checkPlacement, partAt, raftStats } from "../simulation/raft.ts";
import {
  type BuildCursor,
  clampCursor,
  moveBuildCursor,
  PROBLEM_TEXT,
  snapToValid,
} from "./buildCursor.ts";
import { plural } from "./forecast.ts";
import { FocusGroup, type PaperBar, type PaperButton, type PaperCard } from "./paperCard.ts";
import { drawHint, drawParagraph, menuTokens } from "./prompts.ts";
import { PaperScreen, Z_SCREEN } from "./screen.ts";

const GRID_X = 640 - (GRID_COLS * CELL) / 2;
const GRID_Y = RAFT_BASE_Y - GRID_ROWS * CELL;
/** Room round the ghost for its outline and its tick or cross. */
const GHOST_PAD = 20;
const GHOST_W = CELL * 2 + GHOST_PAD * 2;
const HOLD_SEC = 0.4;
const STRIP_Y = 576;
const SLOT_W = 92;
const SLOT_H = 104;
const SIDE_W = 236;

const CLASS_NAMES = { float: "Float", deck: "Deck", room: "Room", fixture: "Fixture" } as const;

type ToolId = "undo" | "take" | "done";
const TOOLS: readonly ToolId[] = ["undo", "take", "done"];

export class BuildScreen extends PaperScreen {
  private cursor: BuildCursor = { kind: "barrel", col: 4, row: 0 };
  private fresh = true;
  private state: GameState | null = null;
  private device: DeviceKind = "gamepad";
  private advice: PartKind = "barrel";
  private problem: CommandProblem | null = null;
  /** Last refusal of something other than the ghost, shown until the next move. */
  private refusal: CommandProblem | null = null;
  /** Mouse only: clicks take parts away instead of adding them. */
  private taking = false;
  /** One hold takes one part. */
  private spent = true;
  private checked = "";
  private checkedKey = -1;
  private pointing = false;

  private plate: PaperCard | null = null;
  private info: PaperCard | null = null;
  private help: PaperCard | null = null;
  private ghost: PaperCard | null = null;
  private grid: PaperButton | null = null;
  private holdFill: PaperBar | null = null;
  private title: PaperCard | null = null;
  private readonly tools = new FocusGroup();
  private readonly board = new FocusGroup();

  build(): void {
    this.title = this.card({
      name: "build-title",
      x: 64,
      y: 40,
      w: SIDE_W,
      h: 56,
      z: Z_SCREEN,
      draw: (ctx) => {
        drawPaperPanel(ctx, 0, 0, SIDE_W, 56, { key: "build-title", fill: "cream" });
        drawArt(ctx, "icon/patch", 32, 28, 0.86);
        drawPaperText(ctx, "Junk Pile", 62, 29, { size: 28, ink: "ink", bold: true });
      },
    });
    this.grid = this.button(
      {
        name: "build-grid",
        x: GRID_X,
        y: GRID_Y,
        w: GRID_COLS * CELL,
        h: GRID_ROWS * CELL,
        z: Z_SCREEN,
        draw: drawGrid,
      },
      this.board,
    );
    this.plate = this.card({
      name: "build-plate",
      x: 320,
      y: 104,
      w: 640,
      h: 56,
      z: Z_SCREEN + 3,
      draw: (ctx) => {
        this.drawPlate(ctx);
      },
    });
    this.holdFill = this.bar({
      name: "build-hold",
      x: 332,
      y: 150,
      w: 616,
      h: 6,
      z: Z_SCREEN + 4,
      ink: "brick",
    });
    this.info = this.card({
      name: "build-info",
      x: 64,
      y: 110,
      w: SIDE_W,
      h: 450,
      z: Z_SCREEN + 1,
      draw: (ctx) => {
        this.drawInfo(ctx);
      },
    });
    TOOLS.forEach((tool, index) => {
      this.button(
        {
          name: `build-${tool}`,
          x: 1216 - SIDE_W,
          y: 110 + index * 72,
          w: SIDE_W,
          h: 60,
          z: Z_SCREEN + 1,
          draw: (ctx) => {
            this.drawTool(ctx, tool);
          },
        },
        this.tools,
      );
    });
    this.help = this.card({
      name: "build-help",
      x: 1216 - SIDE_W,
      y: 330,
      w: SIDE_W,
      h: 230,
      z: Z_SCREEN + 1,
      draw: (ctx) => {
        this.drawHelp(ctx);
      },
    });
    PART_ORDER.forEach((kind, index) => {
      this.button(
        {
          name: `part-${kind}`,
          x: 64 + index * (SLOT_W + 4.36),
          y: STRIP_Y,
          w: SLOT_W,
          h: SLOT_H,
          z: Z_SCREEN + 1,
          draw: (ctx, focused) => {
            this.drawSlot(ctx, kind, focused);
          },
        },
        this.focus,
      );
    });
    this.ghost = this.card({
      name: "build-ghost",
      x: 0,
      y: 0,
      w: GHOST_W,
      h: GHOST_W,
      z: Z_SCREEN + 2,
      draw: (ctx) => {
        this.drawGhost(ctx);
      },
    });
  }

  override setVisible(visible: boolean): void {
    if (visible && !this.shown) {
      this.fresh = true;
      this.taking = false;
      this.refusal = null;
      this.spent = true;
      this.checked = "";
    }
    super.setVisible(visible);
  }

  /** Focus here means the selected part. */
  override setFocus(index: number): void {
    const kind = PART_ORDER[index];
    if (kind && this.state) {
      this.select(this.state, kind);
    }
  }

  setCursor(kind: PartKind, col: number, row: number): void {
    this.cursor = clampCursor(kind, col, row);
    this.fresh = false;
    this.refusal = null;
    this.pointing = false;
  }

  getCursor(): Readonly<BuildCursor> {
    return this.cursor;
  }

  handleInput(input: Readonly<UiInput>, state: GameState): boolean {
    this.open(state);
    const { deps } = this.ui;
    const tool = TOOLS[this.tools.clicked()];
    if (input.cancel || tool === "done") {
      deps.uiSounds?.playBack();
      deps.dispatch({ type: "closeOverlay" });
      return input.cancel;
    }
    if (tool === "take") {
      this.taking = !this.taking;
      this.refusal = null;
    } else if (tool === "undo" || (input.modifierHeld && input.secondaryPressed)) {
      this.spent = true;
      this.tryTo({ type: "undoBuild" });
    }
    this.pickPart(input, state);
    this.moveCursor(input, state);
    const clicked = this.board.clicked() >= 0;
    if (clicked) {
      this.pointAt(input);
    }
    if (clicked && this.taking) {
      this.takeApart(state);
    } else if (clicked || input.confirm) {
      this.place(state, clicked);
    } else if (!input.modifierHeld) {
      this.holdToTake(input, state);
    }
    return false;
  }

  private open(state: GameState): void {
    this.state = state;
    if (this.fresh) {
      this.fresh = false;
      this.advice = suggestedPart(state);
      this.pointing = false;
      this.cursor = snapToValid(state.run.raft, this.advice, 4, 2);
    }
  }

  private tryTo(command: GameCommand): boolean {
    this.refusal = null;
    return this.ui.deps.dispatch(command);
  }

  /** Called with every refusal while building, so the plate can explain it. */
  refuse(problem: CommandProblem): void {
    this.refusal = problem;
  }

  private select(state: GameState, kind: PartKind): void {
    this.refusal = null;
    this.taking = false;
    const { col, row } = this.cursor;
    this.cursor = this.pointing
      ? clampCursor(kind, col, row)
      : snapToValid(state.run.raft, kind, col, row);
  }

  private pickPart(input: Readonly<UiInput>, state: GameState): void {
    const at = PART_ORDER.indexOf(this.cursor.kind);
    const clicked = PART_ORDER[this.focus.clicked()];
    let next = clicked;
    if (!next && input.tabLeft !== input.tabRight) {
      const step = input.tabRight ? 1 : PART_ORDER.length - 1;
      next = PART_ORDER[(at + step) % PART_ORDER.length];
    }
    if (!next && input.tertiary) {
      next = nextGroup(this.cursor.kind);
    }
    if (next) {
      this.select(state, next);
      this.ui.deps.uiSounds?.playMove();
    }
  }

  private moveCursor(input: Readonly<UiInput>, state: GameState): void {
    const dx = Number(input.right) - Number(input.left);
    const dy = Number(input.up) - Number(input.down);
    if (dx !== 0 || dy !== 0) {
      this.pointing = false;
      this.taking = false;
      this.refusal = null;
      this.cursor = moveBuildCursor(
        state.run.raft,
        this.cursor,
        dy === 0 ? dx : 0,
        dy,
        input.modifierHeld,
      );
      this.ui.deps.uiSounds?.playMove();
    } else if (input.pointerMoved && this.grid?.contains(input.pointerX, input.pointerY)) {
      this.pointAt(input);
    }
  }

  private pointAt(input: Readonly<UiInput>): void {
    const col = Math.floor((input.pointerX - GRID_X) / CELL);
    const row = Math.floor((RAFT_BASE_Y - input.pointerY) / CELL);
    // While taking apart, the exact cell matters more than keeping the ghost whole.
    const next = this.taking
      ? {
          kind: this.cursor.kind,
          col: Math.min(GRID_COLS - 1, Math.max(0, col)),
          row: Math.min(GRID_ROWS - 1, Math.max(0, row)),
        }
      : clampCursor(this.cursor.kind, col, row);
    if (next.col !== this.cursor.col || next.row !== this.cursor.row) {
      this.refusal = null;
    }
    this.cursor = next;
    this.pointing = true;
  }

  private place(state: GameState, clicked: boolean): void {
    const { kind, col, row } = this.cursor;
    if (this.tryTo({ type: "place", kind, col, row })) {
      this.ui.deps.uiSounds?.playConfirm();
      if (!clicked) {
        this.cursor = snapToValid(state.run.raft, kind, col, row);
      }
    }
  }

  private target(state: GameState): PlacedPart | null {
    return partAt(state.run.raft, this.cursor.col, this.cursor.row);
  }

  private holdToTake(input: Readonly<UiInput>, state: GameState): void {
    if (input.secondaryPressed) {
      this.spent = false;
      const part = this.target(state);
      if (!part) {
        this.spent = true;
        this.refusal = "outOfBounds";
      } else if (state.build.fresh.includes(part.id)) {
        this.takeApart(state);
      }
    } else if (!this.spent && input.secondaryHeldSec >= HOLD_SEC) {
      this.takeApart(state);
    }
    this.holdFill?.setRatio(this.spent ? 0 : input.secondaryHeldSec / HOLD_SEC);
  }

  private takeApart(state: GameState): void {
    this.spent = true;
    const part = this.target(state);
    if (!part) {
      this.refusal = "outOfBounds";
      return;
    }
    this.tryTo({ type: "dismantle", partId: part.id });
  }

  sync(state: GameState): void {
    this.open(state);
    this.device = this.ui.deps.getDevice();
    const { run, build } = state;
    const { kind, col, row } = this.cursor;
    const part = PARTS[kind];
    const key = run.raft.version * 1000 + row * GRID_COLS + col;
    if (this.checked !== kind || key !== this.checkedKey) {
      this.checked = kind;
      this.checkedKey = key;
      this.problem = checkPlacement(run.raft, kind, col, row);
    }
    const poor = run.pips < part.pips || run.scrap < part.scrap;
    const target = this.target(state);
    const refund = target !== null && build.fresh.includes(target.id);

    this.title?.setVisible(this.shown);
    this.title?.sync();
    this.grid?.setVisible(this.shown);
    this.grid?.put(run.raft.version).sync();
    this.plate?.setVisible(this.shown);
    this.plate?.put(kind).put(this.problem).put(poor).put(this.refusal).put(this.taking);
    this.plate
      ?.put(target?.id ?? null)
      .put(refund)
      .put(this.device)
      .put(run.pips)
      .put(run.scrap)
      .sync();
    this.info?.setVisible(this.shown);
    this.info
      ?.put(kind)
      .put(run.raft.version)
      .put(run.crew.length)
      .put(run.pips)
      .put(run.scrap)
      .put(this.problem)
      .sync();
    this.help?.setVisible(this.shown);
    this.help?.put(this.device).sync();
    this.holdFill?.setVisible(this.shown && !this.spent);
    for (const tool of this.tools.buttons) {
      tool.setVisible(this.shown);
      tool.put(this.device).put(build.undo.length).put(this.taking).sync();
    }
    this.focus.set(PART_ORDER.indexOf(kind));
    this.focus.buttons.forEach((button, index) => {
      const spec = PARTS[PART_ORDER[index] ?? "barrel"];
      button.setVisible(this.shown);
      button.put(run.pips >= spec.pips && run.scrap >= spec.scrap).put(this.advice);
    });
    this.focus.set(PART_ORDER.indexOf(kind));
    this.focus.sync();
    this.syncGhost(kind, col, row, poor, target);
  }

  private syncGhost(
    kind: PartKind,
    col: number,
    row: number,
    poor: boolean,
    target: PlacedPart | null,
  ): void {
    const { ghost } = this;
    if (!ghost) {
      return;
    }
    const taking = this.taking || !this.spent;
    const at = taking && target ? target : { col, row };
    const left = GRID_X + at.col * CELL - GHOST_PAD;
    const bottom = RAFT_BASE_Y - at.row * CELL + GHOST_PAD;
    ghost.setVisible(this.shown);
    ghost.shift(left, bottom - GHOST_W);
    ghost
      .put(kind)
      .put(this.problem === null)
      .put(poor)
      .put(taking);
    ghost.put(taking ? (target?.kind ?? null) : null).sync();
  }

  private drawGhost(ctx: CanvasRenderingContext2D): void {
    const { state, cursor } = this;
    if (!state) {
      return;
    }
    const taking = this.taking || !this.spent;
    const target = taking ? this.target(state) : null;
    const { w, h } = taking ? (target ? PARTS[target.kind] : { w: 1, h: 1 }) : PARTS[cursor.kind];
    const part = PARTS[cursor.kind];
    const ok =
      !taking &&
      this.problem === null &&
      state.run.pips >= part.pips &&
      state.run.scrap >= part.scrap;
    const x = GHOST_PAD;
    const y = GHOST_W - GHOST_PAD - h * CELL;
    if (!taking) {
      ctx.save();
      ctx.globalAlpha = ok ? 0.85 : 0.5;
      drawArt(ctx, `part/${cursor.kind}/whole`, GHOST_PAD, GHOST_W - GHOST_PAD);
      ctx.restore();
    }
    ctx.save();
    ctx.setLineDash(ok ? [] : [12, 8]);
    ctx.strokeStyle = INK.ink;
    ctx.lineWidth = 9;
    ctx.strokeRect(x, y, w * CELL, h * CELL);
    ctx.strokeStyle = ok ? INK.straw : INK.coral;
    ctx.lineWidth = 5;
    ctx.strokeRect(x, y, w * CELL, h * CELL);
    ctx.restore();
    drawArt(ctx, ok ? "icon/tick" : "icon/cross", x + w * CELL - 4, y + 4, 0.72);
  }

  private drawPlate(ctx: CanvasRenderingContext2D): void {
    const { state, cursor, problem, refusal, taking } = this;
    if (!state) {
      return;
    }
    const { run, build } = state;
    const spec = PARTS[cursor.kind];
    const target = this.target(state);
    const lacking = [
      spec.scrap > run.scrap ? `${String(spec.scrap - run.scrap)} more scrap` : "",
      spec.pips > run.pips ? plural(spec.pips - run.pips, "more pip") : "",
    ].filter((text) => text.length > 0);
    let icon: IconId = "cross";
    let text: string;
    if (refusal !== null) {
      text = PROBLEM_TEXT[refusal];
    } else if (taking || (target !== null && problem === "overlap")) {
      text = target
        ? refundText(target, build.fresh.includes(target.id))
        : "Point at a part to take it apart";
      icon = target ? "undo" : "arrow";
    } else if (problem !== null) {
      text = PROBLEM_TEXT[problem];
    } else if (lacking.length > 0) {
      text = `Fits, but you need ${lacking.join(" and ")}`;
    } else {
      icon = "tick";
      text = `${spec.name} fits here`;
    }
    const good = icon === "tick";
    drawPaperPanel(ctx, 0, 0, 640, 56, {
      key: "build-plate",
      fill: good ? "cream" : icon === "cross" ? "coral" : "straw",
    });
    drawArt(ctx, `icon/${icon}`, 32, 27, 0.86);
    drawPaperText(ctx, text, 62, 27, { size: 25, ink: "ink", bold: true, maxWidth: 562 });
  }

  private drawInfo(ctx: CanvasRenderingContext2D): void {
    const { state, cursor } = this;
    if (!state) {
      return;
    }
    const { run } = state;
    const spec = PARTS[cursor.kind];
    drawPaperPanel(ctx, 0, 0, SIDE_W, 450, { key: "build-info", fill: "card" });
    drawPaperText(ctx, spec.name, SIDE_W / 2, 28, {
      size: 26,
      ink: "ink",
      bold: true,
      align: "center",
      maxWidth: SIDE_W - 24,
    });
    drawPartIcon(ctx, cursor.kind, SIDE_W / 2, 146, 70);
    drawPaperText(ctx, CLASS_NAMES[spec.partClass], SIDE_W / 2, 58, {
      size: 22,
      ink: "brick",
      align: "center",
    });
    drawParagraph(ctx, spec.blurb, SIDE_W / 2, 168, {
      size: 22,
      ink: "ink",
      maxWidth: SIDE_W - 24,
      maxLines: 2,
      align: "center",
    });
    drawPrice(ctx, spec.scrap, spec.pips, SIDE_W / 2, 226, 28, 0.76);
    ctx.fillStyle = INK.ink;
    ctx.fillRect(16, 250, SIDE_W - 32, 3);
    const stats = raftStats(run.raft);
    const fits = this.problem === null;
    const sleeps = fits && cursor.kind === "wardrobe" ? 1 : 0;
    const guns = fits && (cursor.kind === "lobber" || cursor.kind === "doubleBass") ? 1 : 0;
    const rows: readonly (readonly [IconId, string, number, number])[] = [
      ["float", "Float", stats.buoyancy, fits ? spec.buoyancy : 0],
      ["weight", "Weight", stats.weight, fits ? spec.weight : 0],
      ["guns", "Guns", stats.guns, guns],
      ["berth", "Berths", stats.berths, sleeps],
    ];
    rows.forEach(([icon, label, now, more], index) => {
      const y = 278 + index * 40;
      drawArt(ctx, `icon/${icon}`, 30, y, 0.66);
      drawPaperText(ctx, label, 54, y, { size: 22, ink: "ink" });
      drawPaperText(
        ctx,
        more > 0 ? `${String(now)}+${String(more)}` : String(now),
        SIDE_W - 16,
        y,
        {
          size: 26,
          ink: "ink",
          bold: true,
          align: "right",
        },
      );
    });
    drawPaperText(ctx, `Crew aboard: ${String(run.crew.length)}`, SIDE_W / 2, 430, {
      size: 22,
      ink: run.crew.length >= stats.berths ? "brick" : "ink",
      bold: run.crew.length >= stats.berths,
      align: "center",
    });
  }

  private drawTool(ctx: CanvasRenderingContext2D, tool: ToolId): void {
    const count = this.state?.build.undo.length ?? 0;
    const active = tool === "take" && this.taking;
    const dead = tool === "undo" && count === 0;
    drawPaperPanel(ctx, 0, 0, SIDE_W, 60, {
      key: `tool-${tool}`,
      fill: active ? "mustard" : tool === "done" ? "cream" : "card",
      dashed: dead,
    });
    const words =
      tool === "undo"
        ? `Undo ${count > 0 ? `(${String(count)})` : ""}`
        : tool === "take"
          ? "Take apart"
          : "Done";
    const action = tool === "done" ? "close" : tool;
    drawHint(ctx, [...menuTokens(action, this.device), ` ${words}`], 16, 31, {
      size: 25,
      ink: "ink",
      bold: true,
      maxWidth: SIDE_W - 30,
    });
  }

  private drawHelp(ctx: CanvasRenderingContext2D): void {
    drawPaperPanel(ctx, 0, 0, SIDE_W, 230, { key: "build-help", fill: "card" });
    const rows = [
      ["move", "Move"],
      ["place", "Place"],
      ["tabs", "Part"],
      ["group", "Next kind"],
      ["anywhere", "Any cell"],
    ] as const;
    rows.forEach(([action, words], index) => {
      const hold = action === "anywhere" ? ["Hold "] : [];
      drawHint(
        ctx,
        [...hold, ...menuTokens(action, this.device), ` ${words}`],
        16,
        30 + index * 42,
        {
          size: 23,
          ink: "ink",
          bold: true,
          maxWidth: SIDE_W - 28,
        },
      );
    });
  }

  private drawSlot(ctx: CanvasRenderingContext2D, kind: PartKind, focused: boolean): void {
    const { run } = this.state ?? {};
    const spec = PARTS[kind];
    const affordable = run !== undefined && run.pips >= spec.pips && run.scrap >= spec.scrap;
    drawPaperPanel(ctx, 0, 0, SLOT_W, SLOT_H, {
      key: `slot-${kind}`,
      fill: focused ? "cream" : kind === this.advice ? "straw" : "card",
      focused,
      dashed: !affordable,
    });
    if (spec.pips > 0) {
      // Two prices do not fit side by side.
      drawPartIcon(ctx, kind, SLOT_W / 2, 50, 42);
      drawPrice(ctx, spec.scrap, 0, SLOT_W / 2, 64, 22, 0.42);
      drawPrice(ctx, 0, spec.pips, SLOT_W / 2, 87, 22, 0.42);
    } else {
      drawPartIcon(ctx, kind, SLOT_W / 2, 66, 56);
      drawPrice(ctx, spec.scrap, 0, SLOT_W / 2, 86, 22, 0.42);
    }
    if (kind === this.advice) {
      drawArt(ctx, "icon/tick", SLOT_W - 12, 12, 0.6);
    }
  }
}

function refundText(part: PlacedPart, fresh: boolean): string {
  const { scrap, pips } = refundFor(part, fresh);
  const back =
    pips > 0 ? `${String(scrap)} scrap, ${plural(pips, "pip")}` : `${String(scrap)} scrap`;
  return `${PARTS[part.kind].name}: take apart for ${back}${fresh ? "" : " (hold)"}`;
}

/** First part of the next class along the strip. */
function nextGroup(kind: PartKind): PartKind {
  const { partClass } = PARTS[kind];
  const at = PART_ORDER.indexOf(kind);
  const later = [...PART_ORDER.slice(at), ...PART_ORDER.slice(0, at)];
  return later.find((other) => PARTS[other].partClass !== partClass) ?? kind;
}

/** A part standing on (x, bottom), as large as fits in a square. */
function drawPartIcon(
  ctx: CanvasRenderingContext2D,
  kind: PartKind,
  x: number,
  bottom: number,
  room: number,
): void {
  const { w, h } = PARTS[kind];
  const id = `part/${kind}/whole` as const;
  const scale = Math.min(room / (w * CELL), room / (h * CELL), room / artInfo(id).height);
  drawArt(ctx, id, x - (w * CELL * scale) / 2, bottom, scale);
}

function drawPrice(
  ctx: CanvasRenderingContext2D,
  scrap: number,
  pips: number,
  x: number,
  y: number,
  size: number,
  iconScale: number,
): void {
  const icon = 46 * iconScale;
  const digits = (value: number): number => String(value).length * size * 0.58;
  const gap = size * 0.18;
  const shown = [scrap, pips].filter((value) => value > 0);
  const width = shown.reduce((sum, value) => sum + icon + digits(value), (shown.length - 1) * gap);
  let left = x - width / 2;
  for (const [value, kind] of [
    [scrap, "scrap"],
    [pips, "pips"],
  ] as const) {
    if (value > 0) {
      drawArt(ctx, `icon/${kind}`, left + icon / 2, y, iconScale);
      drawPaperText(ctx, String(value), left + icon, y + 1, { size, ink: "ink", bold: true });
      left += icon + digits(value) + gap;
    }
  }
}

function drawGrid(ctx: CanvasRenderingContext2D): void {
  const w = GRID_COLS * CELL;
  const h = GRID_ROWS * CELL;
  ctx.fillStyle = "rgba(20, 39, 46, 0.16)";
  ctx.fillRect(0, 0, w, h);
  // The bottom row is the sea: the only place for floats.
  ctx.fillStyle = "rgba(169, 211, 198, 0.3)";
  ctx.fillRect(0, h - CELL, w, CELL);
  ctx.setLineDash([6, 10]);
  for (const [ink, thickness] of [
    [INK.ink, 4],
    [INK.cream, 2],
  ] as const) {
    ctx.strokeStyle = ink;
    ctx.lineWidth = thickness;
    ctx.beginPath();
    for (let col = 0; col <= GRID_COLS; col += 1) {
      ctx.moveTo(col * CELL, 0);
      ctx.lineTo(col * CELL, h);
    }
    for (let row = 0; row <= GRID_ROWS; row += 1) {
      ctx.moveTo(0, row * CELL);
      ctx.lineTo(w, row * CELL);
    }
    ctx.stroke();
  }
  ctx.setLineDash([]);
}
