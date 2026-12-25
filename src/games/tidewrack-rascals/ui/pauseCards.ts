/** The pause screen: the shared overlay, holding two cards printed in our own style. */
import type { Canvas, Scene } from "excalibur";
import { PAUSE_GUIDE_CARD_HEIGHT, PAUSE_GUIDE_CARD_WIDTH } from "../../../shared/pauseGuide.ts";
import {
  PauseGameOverOverlay,
  type PauseGameOverOverlayCallbacks,
} from "../../../shared/pauseOverlay.ts";
import { createCrispCanvas } from "../../../shared/ui.ts";
import type { InlineHintToken } from "../../../shared/xboxIcons.ts";
import { freePicture } from "../art/bitmaps.ts";
import { drawPaperPanel, drawPaperText } from "../art/paperUi.ts";
import { type DeviceKind, VIEW_H, VIEW_W } from "../contracts.ts";
import { inkColor } from "./paperCard.ts";
import { drawHint, measureHint, promptTokens } from "./prompts.ts";

const W = PAUSE_GUIDE_CARD_WIDTH;
const H = PAUSE_GUIDE_CARD_HEIGHT;

type GetDevice = () => DeviceKind;
const onPad: GetDevice = () => "gamepad";

function controlRows(
  device: DeviceKind,
): readonly (readonly [string, readonly InlineHintToken[]])[] {
  const pad = device === "gamepad";
  const on = (action: Parameters<typeof promptTokens>[0]): readonly InlineHintToken[] =>
    promptTokens(action, device);
  return [
    ["Walk and climb", pad ? [{ glyph: "LS" }] : ["[W]", "[A]", "[S]", "[D]"]],
    ["Man a gun, unjam, hop", on("use")],
    ["Aim, then fire", [...on("aim"), " ", ...on("fire")]],
    ["Patch, bail, bash (hold)", on("work")],
    ["Hook flotsam at sea", on("fire")],
    ["Build while sailing", on("build")],
    ["Whistle to the crew", on("whistle")],
    ["Meet the crew", on("crew")],
    ["Board a wavering rival", on("special")],
    ["Flee a fight (hold)", on("back")],
  ];
}

interface Tip {
  readonly title: string;
  readonly lines: readonly [string, string];
}

const TIPS: readonly Tip[] = [
  {
    title: "Keep the water out",
    lines: [
      "Holed floats let it in. Patch them and bail.",
      "At 100 Water a Lucky Cork saves you, once.",
    ],
  },
  {
    title: "One whistle, whole crew",
    lines: [
      "All Hands: guns. Shipshape: patch and bail.",
      "Take Five: eat and sing. Repel: boarders.",
    ],
  },
  {
    title: "Win by scaring them",
    lines: ["Hits drop their flags. No flags, no fight.", "Under half, board them for extra loot."],
  },
  {
    title: "Feed them, pay them",
    lines: ["Hungry or glum crew work more slowly.", "Pay in full and they cheer up."],
  },
];

function drawTitle(ctx: CanvasRenderingContext2D, text: string, key: string): void {
  drawPaperPanel(ctx, 5, 5, W - 14, H - 14, { key, fill: "cream" });
  drawPaperText(ctx, text, W / 2, 30, { size: 27, ink: "brick", bold: true, align: "center" });
}

/** Pass `getDevice` to follow the player; without it the card shows Xbox buttons. */
export function createControlsCard(getDevice: GetDevice = onPad): Canvas {
  return createCrispCanvas({
    width: W,
    height: H,
    draw: (ctx) => {
      drawTitle(ctx, "Paws on", "pause-controls");
      controlRows(getDevice()).forEach(([action, tokens], index) => {
        const y = 64 + index * 32;
        drawPaperText(ctx, action, 24, y, { size: 22, ink: "ink", bold: true });
        const style = { size: 21, ink: "ink" } as const;
        drawHint(ctx, tokens, W - 26 - measureHint(ctx, tokens, style), y, style);
      });
    },
  });
}

export function createTipsCard(): Canvas {
  return createCrispCanvas({
    width: W,
    height: H,
    draw: (ctx) => {
      drawTitle(ctx, "Staying afloat", "pause-tips");
      TIPS.forEach(({ title, lines }, index) => {
        const y = 66 + index * 81;
        drawPaperText(ctx, title, 24, y, { size: 23, ink: "ink", bold: true });
        lines.forEach((line, at) => {
          drawPaperText(ctx, line, 24, y + 25 + at * 25, {
            size: 22,
            ink: "ink",
            maxWidth: W - 50,
          });
        });
      });
    },
  });
}

/**
 * Wraps the shared overlay so its controls card changes with the device in the player's hands.
 * Drive it with the shared `handlePauseOverlayInput(input, menu.overlay, ...)`.
 */
export class PauseMenu {
  readonly overlay: PauseGameOverOverlay;
  private controls: Canvas | null = null;
  private tips: Canvas | null = null;
  private device: DeviceKind = "gamepad";

  constructor(
    private readonly scene: Scene,
    callbacks: Pick<
      PauseGameOverOverlayCallbacks,
      "onResume" | "onReturnToLauncher" | "onHoverPauseButton"
    >,
  ) {
    this.overlay = new PauseGameOverOverlay({
      scene,
      width: VIEW_W,
      height: VIEW_H,
      gameOverTitle: "",
      line3Color: inkColor("cream"),
      createControlsCard: () => {
        this.controls = createControlsCard(() => this.device);
        return this.controls;
      },
      createTipsCard: () => {
        this.tips = createTipsCard();
        return this.tips;
      },
      callbacks: { ...callbacks, onRestart: callbacks.onResume },
    });
  }

  sync(paused: boolean, device: DeviceKind): void {
    if (device !== this.device) {
      this.device = device;
      this.controls?.flagDirty();
    }
    this.overlay.sync({ showPause: paused, showGameOver: false });
    if (!paused) {
      this.freeCards();
    }
  }

  resetPointers(): void {
    this.overlay.resetPointers();
  }

  dispose(): void {
    this.overlay.dispose();
    this.freeCards();
  }

  /** The overlay has let go of both cards by now, and prints new ones for the next pause. */
  private freeCards(): void {
    for (const card of [this.controls, this.tips]) {
      if (card) {
        freePicture(card, this.scene.engine);
      }
    }
    this.controls = null;
    this.tips = null;
  }
}
