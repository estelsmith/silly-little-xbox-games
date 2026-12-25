import { drawArt } from "../art/artRegistry.ts";
import { INK } from "../art/palette.ts";
import { drawPaperPanel, drawPaperText } from "../art/paperUi.ts";
import { APTITUDE, APTITUDE_BONUS, CHEER_GLUM, EAT_BELOW, MAX_CREW } from "../config.ts";
import type { CrewMember, DeviceKind, GameState, UiInput } from "../contracts.ts";
import { crewFace, isAtWork, isRaftPhase, TRAIT_TEXT } from "../simulation/crew.ts";
import { formatJobReason } from "../simulation/jobs.ts";
import { firstName, JOB_NAMES, SPECIES_NAMES, WHISTLES } from "./forecast.ts";
import type { PaperCard } from "./paperCard.ts";
import { drawHint, drawParagraph, menuTokens } from "./prompts.ts";
import { PaperScreen, Z_SCREEN } from "./screen.ts";

const TAB_W = 176;
const TAB_GAP = 15;
const ROW_W = MAX_CREW * TAB_W + (MAX_CREW - 1) * TAB_GAP;
const LEFT = 640 - ROW_W / 2;
const SHEET = { x: LEFT, y: 250, w: ROW_W, h: 352 } as const;
const CLOSE = MAX_CREW;

/** What this crew member is up to, as one sentence. */
export function crewSentence(member: CrewMember, state: GameState): string {
  if (member.soggySec > 0) {
    return `In the sea. Back aboard in ${String(Math.ceil(member.soggySec))} s`;
  }
  if (member.dizzySec > 0) {
    return "Seeing stars. Give it a moment";
  }
  if (!isRaftPhase(state.phase)) {
    return "Off duty until you sail";
  }
  const { job, reason } = member.assignment;
  return formatJobReason(job, reason);
}

export class CrewCards extends PaperScreen {
  private header: PaperCard | null = null;
  private sheet: PaperCard | null = null;
  private state: GameState | null = null;
  private device: DeviceKind = "gamepad";
  private picked = 0;

  build(): void {
    this.backdrop("#14272EB3", Z_SCREEN);
    this.header = this.card({
      name: "crew-header",
      x: LEFT,
      y: 60,
      w: ROW_W,
      h: 44,
      z: Z_SCREEN + 1,
      draw: (ctx) => {
        const { run } = this.state ?? {};
        const whistle = WHISTLES[run?.whistle ?? "steady"];
        drawPaperText(ctx, "The crew", 0, 22, { size: 34, ink: "cream", bold: true });
        drawPaperText(ctx, `Whistle: ${whistle.name}. ${whistle.effect}`, ROW_W, 23, {
          size: 24,
          ink: "straw",
          align: "right",
        });
      },
    });
    for (let i = 0; i < MAX_CREW; i += 1) {
      this.button(
        {
          name: `crew-tab-${String(i)}`,
          x: LEFT + i * (TAB_W + TAB_GAP),
          y: 124,
          w: TAB_W,
          h: 108,
          z: Z_SCREEN + 1,
          draw: (ctx, focused) => {
            this.drawTab(ctx, i, focused);
          },
        },
        this.focus,
      );
    }
    this.button(
      {
        name: "crew-close",
        x: 640 - 130,
        y: 622,
        w: 260,
        h: 58,
        z: Z_SCREEN + 1,
        draw: (ctx, focused) => {
          drawPaperPanel(ctx, 0, 0, 260, 58, { key: "crew-close", fill: "cream", focused });
          drawHint(ctx, [...menuTokens("close", this.device), " Close"], 130, 30, {
            size: 25,
            ink: "ink",
            bold: true,
            align: "center",
          });
        },
      },
      this.focus,
    );
    this.sheet = this.card({
      name: "crew-sheet",
      ...SHEET,
      z: Z_SCREEN + 1,
      draw: (ctx) => {
        this.drawSheet(ctx);
      },
    });
  }

  handleInput(input: Readonly<UiInput>, _state: GameState): boolean {
    const pressed = this.choose(input);
    const close = input.cancel || input.tabLeft || pressed === CLOSE;
    if (close) {
      this.ui.deps.uiSounds?.playBack();
      this.ui.deps.dispatch({ type: "closeOverlay" });
    }
    return input.cancel;
  }

  sync(state: GameState): void {
    const { crew, whistle } = state.run;
    this.state = state;
    this.device = this.ui.deps.getDevice();
    this.header?.setVisible(this.shown);
    this.header?.put(whistle).sync();
    this.focus.buttons.forEach((button, index) => {
      const member = crew[index];
      button.setVisible(this.shown && (index === CLOSE || member !== undefined));
      button
        .put(member?.id ?? null)
        .put(member?.species ?? null)
        .put(member ? crewFace(member) : null)
        .put(this.device);
    });
    this.focus.sync();
    if (this.focus.index < crew.length) {
      this.picked = this.focus.index;
    }
    this.picked = Math.min(this.picked, Math.max(0, crew.length - 1));
    const member = crew[this.picked];
    this.sheet?.setVisible(this.shown && member !== undefined);
    if (member) {
      this.sheet
        ?.put(member.id)
        .put(member.species)
        .put(crewFace(member))
        .put(Math.round(member.belly))
        .put(Math.round(member.cheer))
        .put(member.assignment.slotKey)
        .put(member.assignment.reason.code)
        .put(Math.ceil(member.soggySec))
        .put(state.phase)
        .sync();
    }
  }

  private drawTab(ctx: CanvasRenderingContext2D, index: number, focused: boolean): void {
    const member = this.state?.run.crew[index];
    if (!member) {
      return;
    }
    drawPaperPanel(ctx, 0, 0, TAB_W, 108, {
      key: `crew-tab-${String(member.id)}`,
      fill: focused || index === this.picked ? "cream" : "card",
      focused,
    });
    drawArt(ctx, `face/${member.species}/${crewFace(member)}`, TAB_W / 2, 40, 1.05);
    drawPaperText(ctx, firstName(member.name), TAB_W / 2, 88, {
      size: 22,
      ink: "ink",
      bold: true,
      align: "center",
      maxWidth: TAB_W - 16,
    });
  }

  private drawSheet(ctx: CanvasRenderingContext2D): void {
    const { state } = this;
    const member = state?.run.crew[this.picked];
    if (!state || !member) {
      return;
    }
    drawPaperPanel(ctx, 0, 0, SHEET.w, SHEET.h, { key: "crew-sheet", fill: "cream" });
    drawArt(ctx, `face/${member.species}/${crewFace(member)}`, 86, 84, 2);
    drawPaperText(ctx, member.name, 176, 44, { size: 34, ink: "ink", bold: true, maxWidth: 380 });
    const knack = APTITUDE[member.species];
    const faster = Math.round((APTITUDE_BONUS - 1) * 100);
    drawPaperText(
      ctx,
      `${SPECIES_NAMES[member.species]}. ${String(faster)}% better at ${KNACK_WORDS[knack]}`,
      176,
      84,
      { size: 23, ink: "ink", maxWidth: 380 },
    );
    this.drawNeed(ctx, "Belly", member.belly, EAT_BELOW, 44);
    this.drawNeed(ctx, "Cheer", member.cheer, CHEER_GLUM, 98);

    drawPaperPanel(ctx, 24, 158, SHEET.w - 48, 76, { key: "crew-now", fill: "straw" });
    const working = isRaftPhase(state.phase) && member.soggySec <= 0 && member.dizzySec <= 0;
    drawArt(ctx, `icon/${working ? member.assignment.job : "idle"}`, 62, 196, 1);
    const walking = working && member.assignment.job !== "idle" && !isAtWork(member);
    drawParagraph(ctx, crewSentence(member, state), 104, 196, {
      size: 27,
      ink: "ink",
      bold: true,
      maxWidth: walking ? 620 : 780,
      maxLines: 1,
    });
    if (walking) {
      drawPaperText(ctx, "On the way", SHEET.w - 48, 197, {
        size: 22,
        ink: "brick",
        align: "right",
      });
    }

    const trait = TRAIT_TEXT[member.trait];
    drawPaperText(ctx, trait.name, 28, 268, { size: 26, ink: "brick", bold: true });
    drawPaperText(ctx, trait.effect, 28, 308, { size: 24, ink: "ink", maxWidth: SHEET.w - 56 });
  }

  private drawNeed(
    ctx: CanvasRenderingContext2D,
    label: string,
    value: number,
    low: number,
    y: number,
  ): void {
    const x = 586;
    const hungry = value < low;
    drawPaperText(ctx, label, x, y, { size: 24, ink: "ink", bold: true });
    ctx.fillStyle = INK.ink;
    ctx.fillRect(x + 80, y - 14, 180, 28);
    ctx.fillStyle = hungry ? INK.coral : INK.teal;
    ctx.fillRect(x + 84, y - 10, 172 * Math.min(1, Math.max(0, value / 100)), 20);
    drawPaperText(ctx, String(Math.round(value)), SHEET.w - 28, y, {
      size: 26,
      ink: hungry ? "brick" : "ink",
      bold: true,
      align: "right",
    });
  }
}

const KNACK_WORDS: Readonly<Record<keyof typeof JOB_NAMES, string>> = {
  ...JOB_NAMES,
  guns: "the guns",
  sails: "the sails",
  bash: "bashing",
};
