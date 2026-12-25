/** Things that just happened: one banner at a time, plus a short stack of gains during play. */
import type { InlineHintToken } from "../../../shared/xboxIcons.ts";
import type { InkName } from "../art/palette.ts";
import { drawPaperPanel } from "../art/paperUi.ts";
import {
  BRAWL_LOOT_BONUS,
  BRAWL_LOSS_WATER,
  DIG_BELL_SEC,
  PULL_FILL_WATER,
  WREN_HOLD_SEC,
  WREN_KO_GOAL,
} from "../config.ts";
import type {
  CommandProblem,
  DeviceKind,
  GameState,
  HintId,
  PhaseId,
  SimEvent,
} from "../contracts.ts";
import { PROBLEM_TEXT } from "./buildCursor.ts";
import { firstName, signed } from "./forecast.ts";
import type { PaperCard } from "./paperCard.ts";
import { drawHint, measureHint, promptTokens } from "./prompts.ts";
import { PaperLayer, Z_NOTICE } from "./screen.ts";

type Tone = "alert" | "news" | "hint";

interface Notice {
  readonly tone: Tone;
  /** Written for a device, so a banner follows the player from pad to keyboard. */
  readonly tokens: (device: DeviceKind) => readonly InlineHintToken[];
  /** Set for hints only. */
  readonly hint: HintId | null;
  /** Unique, so the banner is redrawn for every new notice. */
  readonly id: number;
  leftSec: number;
}

const TONE_INK: Readonly<Record<Tone, InkName>> = { alert: "coral", news: "cream", hint: "straw" };
const BANNER_SEC = 2.8;
const TOAST_SEC = 2.6;
const TOASTS = 3;
const QUEUE = 4;
const BANNER_W = 700;
const BANNER_H = 50;
const TOAST_W = 480;
const TOAST_H = 38;
/** Below the banner, which can be wide enough to reach this side. */
const TOAST_Y = 198;
const PLAY_DROP = 34;

const PLAY_PHASES: ReadonlySet<PhaseId> = new Set(["sailing", "fight", "finale", "brawl", "dig"]);

/** Calls to action, worth nothing once there is no play left to act in. */
const PLAY_ONLY: ReadonlySet<SimEvent["type"]> = new Set([
  "boardersIncoming",
  "gunJammed",
  "gustWarning",
  "dimmed",
  "grapnelReady",
  "finaleStage",
  "pullFilled",
  "tideBell",
  "wentSoggy",
  "chestStolen",
  "chestDug",
]);

export function isPlayPhase(phase: PhaseId): boolean {
  return PLAY_PHASES.has(phase);
}

const BOARDING_STAKES = `win ${String(BRAWL_LOOT_BONUS * 100)}% more loot, or take ${String(BRAWL_LOSS_WATER)} Water`;

export function hintTokens(hint: HintId, device: DeviceKind): readonly InlineHintToken[] {
  switch (hint) {
    case "hook":
      return [...promptTokens("fire", device), " hooks whatever drifts past"];
    case "build":
      return [...promptTokens("build", device), " builds more raft. Time stops while you do"];
    case "patch":
      return ["Stand by the damage and hold ", ...promptTokens("work", device), " to patch it"];
    case "station":
      return ["Stand by a gun and press ", ...promptTokens("use", device), " to man it"];
    case "whistle":
      return [...promptTokens("whistle", device), " whistles the whole crew onto one thing"];
    case "grapnel":
      return [...promptTokens("special", device), ` boards them: ${BOARDING_STAKES}`];
    case "dig":
      return [
        "Hold ",
        ...promptTokens("work", device),
        " on a mound. The vane points to good ones",
      ];
  }
}

const STAGE_NEWS: readonly string[] = [
  "The Stilts: break all three legs of the mill",
  `The Tidying: knock out ${String(WREN_KO_GOAL)} wrens, or hold on for ${String(WREN_HOLD_SEC)} s`,
  "The Pull: break four pins before the meter fills",
];

interface Feeling {
  readonly amount: number;
  readonly cause: string;
  readonly crewId: number;
  count: number;
}

export class Notices extends PaperLayer {
  private banner: PaperCard | null = null;
  private readonly toastCards: PaperCard[] = [];
  private readonly queue: Notice[] = [];
  private readonly toasts: { text: string; leftSec: number }[] = [];
  private current: Notice | null = null;
  private hint: Notice | null = null;
  private device: DeviceKind = "gamepad";
  private dropped = false;

  build(): void {
    this.banner = this.card({
      name: "banner",
      x: 640 - BANNER_W / 2,
      y: 104,
      w: BANNER_W,
      h: BANNER_H,
      z: Z_NOTICE,
      draw: (ctx) => {
        this.drawBanner(ctx);
      },
    });
    for (let i = 0; i < TOASTS; i += 1) {
      this.toastCards.push(
        this.card({
          name: `toast-${String(i)}`,
          x: 1216 - TOAST_W,
          y: TOAST_Y + i * 44,
          w: TOAST_W,
          h: TOAST_H,
          z: Z_NOTICE,
          draw: (ctx) => {
            this.drawToast(ctx, i);
          },
        }),
      );
    }
    this.setVisible(true);
  }

  clear(): void {
    this.queue.length = 0;
    this.toasts.length = 0;
    this.current = null;
  }

  handleEvents(events: readonly SimEvent[], state: GameState): void {
    for (const event of events) {
      if (event.type === "phaseChanged") {
        this.changePhase(event.from, event.to);
      }
    }
    // By now the whole batch has happened, so anything the end of play overtook is old news.
    const ashore = !isPlayPhase(state.phase);
    const sank = state.phase === "result" || events.some((event) => event.type === "swamped");
    const feelings: Feeling[] = [];
    for (const event of events) {
      if (event.type === "cheerChanged") {
        const same = feelings.find((f) => f.cause === event.cause && f.amount === event.amount);
        if (same) {
          same.count += 1;
        } else {
          const { amount, cause, crewId } = event;
          feelings.push({ amount, cause, crewId, count: 1 });
        }
      } else if (
        !(ashore && PLAY_ONLY.has(event.type)) &&
        !(sank && event.type === "surrendered")
      ) {
        this.handleEvent(event, state);
      }
    }
    // The oddity card already lists what changed.
    if (state.phase !== "oddity" && state.phase !== "result") {
      for (const { amount, cause, crewId, count } of feelings) {
        const everyone = count > 1 && count === state.run.crew.length;
        const who = everyone
          ? "Everyone"
          : count > 1
            ? `${String(count)} crew`
            : firstName(crewName(state, crewId));
        this.tell(state, `${who} ${signed(amount)} Cheer: ${cause}`);
      }
    }
  }

  private changePhase(from: PhaseId, to: PhaseId): void {
    if (to === "title" || to === "result" || from === "title") {
      this.clear();
      return;
    }
    if (isPlayPhase(to)) {
      // Whatever was news before, such as a chance to board, is over now.
      this.queue.length = 0;
      this.current = null;
    }
    if (this.current?.tone === "alert") {
      this.current = null;
    }
  }

  private handleEvent(event: SimEvent, state: GameState): void {
    switch (event.type) {
      case "refused":
        // The build screen explains refusals beside the ghost.
        if (state.overlay !== "build") {
          this.refuse(event.problem);
        }
        return;
      case "gained":
        this.gained(event, state);
        return;
      case "boardersIncoming":
        this.alert([`Boarders! ${String(event.count)} climbing aboard`]);
        return;
      case "gunJammed":
        this.alert((device) => [
          "Paperwork! Stand by the jammed gun and press ",
          ...promptTokens("use", device),
        ]);
        return;
      case "gustWarning":
        this.alert([`Bell! A gust is about to push shots ${event.dir > 0 ? "right" : "left"}`]);
        return;
      case "dimmed":
        this.alert([`Lights out! No landing marks for ${String(Math.round(event.seconds))} s`]);
        return;
      case "grapnelReady":
        // The first time, the longer-lived hint says the same thing.
        if (state.run.hintsSeen.includes("grapnel")) {
          this.news((device) => ["They are wavering. ", ...hintTokens("grapnel", device)]);
        }
        return;
      case "surrendered":
        this.news(["They have given up!"]);
        return;
      case "finaleStage":
        this.news([STAGE_NEWS[event.stage] ?? ""]);
        return;
      case "pullFilled":
        this.alert([`The stopper shifts! +${String(PULL_FILL_WATER)} Water`]);
        return;
      case "tideBell":
        this.alert([`Tide bell! ${String(DIG_BELL_SEC)} s left. Get back to the raft`]);
        return;
      case "swamped":
        if (state.phase !== "result") {
          this.alert([
            `Swamped! A Cork kept you afloat. ${event.corksLeft === 0 ? "None" : String(event.corksLeft)} left`,
          ]);
        }
        return;
      case "wentSoggy":
        this.toast(`${crewName(state, event.crewId)} fell in`);
        return;
      case "chestStolen":
        this.alert((device) => [
          "A goose has your chest! Catch it and press ",
          ...promptTokens("work", device),
        ]);
        return;
      case "chestDug":
        if (!event.good) {
          this.toast("Only an old boot");
        }
        return;
      default:
    }
  }

  private gained(event: Extract<SimEvent, { type: "gained" }>, state: GameState): void {
    const parts = [
      event.pips === 0 ? "" : `${signed(event.pips)} pips`,
      event.scrap === 0 ? "" : `${signed(event.scrap)} scrap`,
      event.grub === 0 ? "" : `${signed(event.grub)} grub`,
    ].filter((part) => part.length > 0);
    // At a harbour the purse is next to the button that was pressed.
    if (parts.length > 0 && state.phase !== "harbour" && state.phase !== "oddity") {
      this.tell(state, `${parts.join(", ")}: ${event.cause}`);
    }
  }

  private refuse(problem: CommandProblem): void {
    this.alert([PROBLEM_TEXT[problem]]);
  }

  /** In play a small toast at the side; in menus, a banner that waits its turn. */
  private tell(state: GameState, text: string): void {
    if (isPlayPhase(state.phase)) {
      this.toast(text);
    } else if (this.queue.length < QUEUE) {
      this.queue.push(notice("news", [text]));
    }
  }

  private toast(text: string): void {
    this.toasts.push({ text, leftSec: TOAST_SEC });
    if (this.toasts.length > TOASTS) {
      this.toasts.shift();
    }
  }

  private news(tokens: Tokens): void {
    this.current = notice("news", tokens);
  }

  /** Alerts never wait. */
  private alert(tokens: Tokens): void {
    this.current = notice("alert", tokens);
  }

  step(dtSec: number): void {
    if (this.current) {
      this.current.leftSec -= dtSec;
      if (this.current.leftSec <= 0) {
        this.current = null;
      }
    }
    this.current ??= this.queue.shift() ?? null;
    for (const toast of this.toasts) {
      toast.leftSec -= dtSec;
    }
    while (this.toasts[0] && this.toasts[0].leftSec <= 0) {
      this.toasts.shift();
    }
  }

  sync(state: GameState): void {
    this.device = this.ui.deps.getDevice();
    const playing = isPlayPhase(state.phase) && state.overlay === "none";
    this.syncHint(state, playing);
    const { banner, current } = this;
    if (banner) {
      if (playing !== this.dropped) {
        this.dropped = playing;
        banner.shift(0, playing ? PLAY_DROP : 0);
      }
      // Building and crew cards have the middle of the screen to themselves.
      banner.setVisible(current !== null && state.overlay === "none");
      banner
        .put(current?.id ?? null)
        .put(this.device)
        .sync();
    }
    this.toastCards.forEach((card, index) => {
      const toast = this.toasts[index];
      card.setVisible(toast !== undefined && playing);
      card.put(toast?.text ?? null).sync();
    });
  }

  /** A hint fills the banner whenever nothing more urgent does. */
  private syncHint(state: GameState, playing: boolean): void {
    const { hint } = state;
    if (hint === null || !playing) {
      if (this.hint && this.current === this.hint) {
        this.current = null;
      }
      this.hint = null;
      return;
    }
    if (this.hint?.hint !== hint) {
      if (this.current === this.hint) {
        this.current = null;
      }
      this.hint = notice("hint", (device) => hintTokens(hint, device), hint);
      this.hint.leftSec = Infinity;
    }
    this.current ??= this.hint;
  }

  private drawBanner(ctx: CanvasRenderingContext2D): void {
    const { current } = this;
    if (!current) {
      return;
    }
    const style = { size: 24, ink: "ink", bold: true, maxWidth: BANNER_W - 40 } as const;
    const tokens = current.tokens(this.device);
    const width = Math.min(BANNER_W, measureHint(ctx, tokens, style) + 48);
    drawPaperPanel(ctx, (BANNER_W - width) / 2, 0, width, BANNER_H, {
      key: `banner-${current.tone}`,
      fill: TONE_INK[current.tone],
    });
    drawHint(ctx, tokens, BANNER_W / 2, BANNER_H / 2, { ...style, align: "center" });
  }

  private drawToast(ctx: CanvasRenderingContext2D, index: number): void {
    const toast = this.toasts[index];
    if (!toast) {
      return;
    }
    const style = { size: 22, ink: "ink", bold: true, maxWidth: TOAST_W - 28 } as const;
    const width = Math.min(TOAST_W, measureHint(ctx, [toast.text], style) + 28);
    drawPaperPanel(ctx, TOAST_W - width, 0, width, TOAST_H, { key: "toast", fill: "card" });
    drawHint(ctx, [toast.text], TOAST_W - width / 2, TOAST_H / 2 + 1, {
      ...style,
      align: "center",
    });
  }

  override dispose(): void {
    this.clear();
    super.dispose();
    this.toastCards.length = 0;
    this.banner = null;
  }
}

type Tokens = readonly InlineHintToken[] | ((device: DeviceKind) => readonly InlineHintToken[]);

let lastId = 0;

function notice(tone: Tone, tokens: Tokens, hint: HintId | null = null): Notice {
  lastId += 1;
  return {
    tone,
    hint,
    id: lastId,
    tokens: typeof tokens === "function" ? tokens : () => tokens,
    leftSec: BANNER_SEC,
  };
}

function crewName(state: GameState, crewId: number): string {
  return state.run.crew.find((member) => member.id === crewId)?.name ?? "The Captain";
}
