import { UI_FONT_FAMILY } from "../../../shared/ui.ts";
import { drawArt } from "../art/artRegistry.ts";
import { INK } from "../art/palette.ts";
import { drawPaperPanel, drawPaperText } from "../art/paperUi.ts";
import { DIFFICULTY, REGIONS } from "../config.ts";
import type {
  DeviceKind,
  DifficultyId,
  GameSettings,
  GameState,
  RunState,
  UiInput,
} from "../contracts.ts";
import { regionIndex } from "../simulation/duel.ts";
import { DIFFICULTY_NAMES, difficultyText, plural } from "./forecast.ts";
import type { PaperButton, PaperCard } from "./paperCard.ts";
import { drawHint, drawParagraph, menuTokens } from "./prompts.ts";
import { PaperScreen, Z_SCREEN } from "./screen.ts";

type RowId = "new" | "continue" | "weather" | "music" | "sfx" | "shake" | "wobble" | "launcher";

const ROWS: readonly RowId[] = [
  "continue",
  "new",
  "weather",
  "music",
  "sfx",
  "shake",
  "wobble",
  "launcher",
];
const LABELS: Readonly<Record<RowId, string>> = {
  new: "New Voyage",
  continue: "Continue",
  weather: "Weather",
  music: "Music",
  sfx: "Sounds",
  shake: "Shake",
  wobble: "Print Wobble",
  launcher: "Back to Launcher",
};
const WEATHERS = Object.keys(DIFFICULTY) as DifficultyId[];
const LOUDEST = 10;
const ROW_X = 64;
const ROW_W = 420;
const ROW_H = 50;
const ROW_STEP = 60;
const ROW_TOP = 196;
/** Click zones for the two arrows of an adjustable row, measured from its right edge. */
const LESS_ZONE = 196;
const MORE_ZONE = 48;

function isDial(id: RowId): boolean {
  return id === "weather" || id === "music" || id === "sfx" || id === "shake" || id === "wobble";
}

export class TitleScreen extends PaperScreen {
  private readonly rows: PaperButton[] = [];
  private logo: PaperCard | null = null;
  private notes: PaperCard | null = null;
  private saved: RunState | null = null;
  private settings: GameSettings | null = null;
  private device: DeviceKind = "gamepad";
  /** New Voyage has been pressed once while a voyage was saved. */
  private armed = false;
  private fresh = true;

  build(): void {
    this.logo = this.card({
      name: "logo",
      x: 190,
      y: 40,
      w: 900,
      h: 124,
      z: Z_SCREEN,
      draw: drawLogo,
    });
    ROWS.forEach((id, index) => {
      this.rows.push(
        this.button(
          {
            name: `title-${id}`,
            x: ROW_X,
            y: ROW_TOP + index * ROW_STEP,
            w: ROW_W,
            h: ROW_H,
            z: Z_SCREEN,
            draw: (ctx, focused) => {
              this.drawRow(ctx, id, focused);
            },
          },
          this.focus,
        ),
      );
    });
    this.notes = this.card({
      name: "title-notes",
      x: 800,
      y: 446,
      w: 416,
      h: 234,
      z: Z_SCREEN,
      draw: (ctx) => {
        this.drawNotes(ctx);
      },
    });
  }

  override setVisible(visible: boolean): void {
    if (visible && !this.shown) {
      this.fresh = true;
      this.armed = false;
    }
    super.setVisible(visible);
  }

  handleInput(input: Readonly<UiInput>, _state: GameState): boolean {
    const before = this.focus.index;
    const id = ROWS[before];
    if (id && isDial(id) && (input.left || input.right)) {
      this.adjust(id, input.right ? 1 : -1, false);
      return false;
    }
    const pressed = this.choose(input, this.focus, ROWS.indexOf("launcher"));
    if (this.focus.index !== before) {
      this.armed = false;
    }
    const chosen = ROWS[pressed];
    if (chosen) {
      this.press(chosen, input);
      return false;
    }
    if (input.cancel) {
      // One press points at the way out, so nobody leaves by accident.
      const last = ROWS.length - 1;
      if (this.focus.index === last) {
        this.ui.deps.returnToLauncher();
      } else {
        this.armed = false;
        this.focus.set(last);
        this.ui.deps.uiSounds?.playBack();
      }
      return true;
    }
    return false;
  }

  private press(id: RowId, input: Readonly<UiInput>): void {
    const { deps } = this.ui;
    switch (id) {
      case "new":
        if (deps.getSavedRun() && !this.armed) {
          this.armed = true;
          return;
        }
        deps.dispatch({
          type: "newRun",
          seed: deps.newSeed(),
          difficulty: deps.getSettings().difficulty,
        });
        return;
      case "continue": {
        const run = deps.getSavedRun();
        if (run) {
          deps.dispatch({ type: "continueRun", run });
        }
        return;
      }
      case "launcher":
        deps.returnToLauncher();
        return;
      default: {
        // A click on the left arrow goes down; anything else goes up, around the end if need be.
        const fromRight = ROW_X + ROW_W - input.pointerX;
        const less = !input.confirm && fromRight <= LESS_ZONE && fromRight > LESS_ZONE - MORE_ZONE;
        this.adjust(id, less ? -1 : 1, !less);
      }
    }
  }

  private adjust(id: RowId, step: 1 | -1, wrap: boolean): void {
    const { deps } = this.ui;
    const now = deps.getSettings();
    const dial = (value: number): number =>
      wrap && value + step > LOUDEST ? 0 : Math.min(LOUDEST, Math.max(0, value + step));
    let next = now;
    if (id === "weather") {
      const at = WEATHERS.indexOf(now.difficulty) + step + WEATHERS.length;
      next = { ...now, difficulty: WEATHERS[at % WEATHERS.length] ?? now.difficulty };
    } else if (id === "music" || id === "sfx") {
      next = { ...now, [id]: dial(now[id]) };
    } else if (id === "shake" || id === "wobble") {
      next = { ...now, [id]: !now[id] };
    }
    deps.setSettings(next);
    deps.uiSounds?.playMove();
  }

  sync(_state: GameState): void {
    const { deps } = this.ui;
    this.device = deps.getDevice();
    this.saved = deps.getSavedRun();
    const settings = deps.getSettings();
    this.settings = settings;
    const records = deps.getRecords();
    this.logo?.setVisible(this.shown);
    this.logo?.sync();
    this.rows.forEach((row, index) => {
      const id = ROWS[index] ?? "new";
      row.setVisible(this.shown && (id !== "continue" || this.saved !== null));
      row.put(this.valueText(id)).put(id === "new" && this.armed);
    });
    if (this.fresh) {
      this.fresh = false;
      this.focus.set(ROWS.indexOf(this.saved ? "continue" : "new"));
    }
    this.focus.sync();
    this.notes?.setVisible(this.shown);
    this.notes
      ?.put(this.focus.index)
      .put(settings.difficulty)
      .put(this.armed)
      .put(this.device)
      .put(records.bestScore)
      .put(records.voyagesWon)
      .put(this.saved?.columnIndex ?? -1)
      .put(this.saved?.pips ?? -1)
      .sync();
  }

  private valueText(id: RowId): string {
    const { settings } = this;
    if (!settings) {
      return "";
    }
    switch (id) {
      case "weather":
        return DIFFICULTY_NAMES[settings.difficulty];
      case "music":
      case "sfx":
        return settings[id] === 0 ? "Off" : String(settings[id]);
      case "shake":
      case "wobble":
        return settings[id] ? "On" : "Off";
      default:
        return "";
    }
  }

  private drawRow(ctx: CanvasRenderingContext2D, id: RowId, focused: boolean): void {
    const warning = id === "new" && this.armed;
    drawPaperPanel(ctx, 0, 0, ROW_W, ROW_H, {
      key: `title-${id}`,
      fill: warning ? "coral" : focused ? "cream" : "card",
      focused,
    });
    drawPaperText(ctx, warning ? "Press again to start over" : LABELS[id], 20, ROW_H / 2 + 1, {
      size: 26,
      ink: "ink",
      bold: true,
      maxWidth: isDial(id) ? 190 : ROW_W - 40,
    });
    if (!isDial(id)) {
      return;
    }
    const middle = ROW_W - (LESS_ZONE + 8) / 2;
    drawPaperText(ctx, this.valueText(id), middle, ROW_H / 2 + 1, {
      size: 25,
      ink: "ink",
      bold: true,
      align: "center",
      maxWidth: 110,
    });
    ctx.fillStyle = focused ? INK.brick : INK.ink;
    for (const side of [-1, 1]) {
      const x = middle + side * 76;
      ctx.beginPath();
      ctx.moveTo(x - side * 7, ROW_H / 2 - 11);
      ctx.lineTo(x + side * 9, ROW_H / 2);
      ctx.lineTo(x - side * 7, ROW_H / 2 + 11);
      ctx.closePath();
      ctx.fill();
    }
  }

  private about(id: RowId): string {
    const { saved, settings } = this;
    switch (id) {
      case "new":
        return saved
          ? "Bolt a raft together and go. This replaces your saved voyage."
          : "Bolt a raft together, whistle up a crew, and save the sea from being tidied.";
      case "continue": {
        if (!saved) {
          return "";
        }
        const region = REGIONS[regionIndex(saved)]?.name ?? "";
        return `${region}: ${plural(saved.crew.length, "crew", "crew")}, ${plural(saved.pips, "pip")}, ${plural(saved.corks, "Cork")} left. Picks up at ${saved.isAshore ? "the quay you washed up at" : "your last chart"}.`;
      }
      case "weather":
        return difficultyText(settings?.difficulty ?? "blustery");
      case "music":
        return "How loudly the harbour band wheezes.";
      case "sfx":
        return "Thuds, splashes, quacks and whistles.";
      case "shake":
        return "Rattles the picture when something heavy lands.";
      case "wobble":
        return "Makes everybody jiggle like a hand-pulled print.";
      case "launcher":
        return "Put the raft away and pick another game.";
    }
  }

  private drawNotes(ctx: CanvasRenderingContext2D): void {
    drawPaperPanel(ctx, 0, 0, 416, 234, { key: "title-notes", fill: "card" });
    const id = ROWS[this.focus.index] ?? "new";
    drawPaperText(ctx, LABELS[id], 20, 28, { size: 26, ink: "ink", bold: true });
    drawParagraph(ctx, this.about(id), 20, 62, {
      size: 22,
      ink: "ink",
      maxWidth: 376,
      maxLines: 4,
    });
    const { bestScore, voyagesWon } = this.ui.deps.getRecords();
    drawPaperText(ctx, `Best score ${String(bestScore)}`, 20, 172, {
      size: 22,
      ink: "brick",
      bold: true,
    });
    drawPaperText(ctx, `Won ${String(voyagesWon)}`, 396, 172, {
      size: 22,
      ink: "brick",
      bold: true,
      align: "right",
    });
    const tokens = isDial(id)
      ? [...menuTokens("move", this.device), " Left or right to change"]
      : [...menuTokens("choose", this.device), " Choose"];
    drawHint(ctx, tokens, 20, 208, { size: 22, ink: "ink", bold: true, maxWidth: 376 });
  }
}

function drawLogo(ctx: CanvasRenderingContext2D): void {
  drawPaperPanel(ctx, 0, 0, 900, 124, { key: "logo", fill: "ink" });
  drawArt(ctx, "face/puffin/fine", 62, 62, 1.35);
  ctx.save();
  ctx.translate(838, 62);
  ctx.scale(-1, 1);
  drawArt(ctx, "face/crab/fine", 0, 0, 1.35);
  ctx.restore();
  ctx.save();
  ctx.font = `900 66px ${UI_FONT_FAMILY}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const words = "TIDEWRACK RASCALS";
  const squeeze = Math.min(1, 660 / Math.max(1, ctx.measureText(words).width));
  ctx.translate(450, 50);
  ctx.scale(squeeze, 1);
  // Two plates, slightly out of register.
  ctx.fillStyle = INK.coral;
  ctx.fillText(words, 3, 3);
  ctx.fillStyle = INK.cream;
  ctx.fillText(words, 0, 0);
  ctx.restore();
  drawPaperText(ctx, "A raft made of furniture. A crew made of animals.", 450, 98, {
    size: 23,
    ink: "straw",
    align: "center",
    maxWidth: 660,
  });
}
