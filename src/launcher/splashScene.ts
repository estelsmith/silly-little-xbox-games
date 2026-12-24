import {
  Actor,
  Scene,
  vec,
  type Canvas,
  type Engine,
  type SceneActivationContext,
  type Subscription,
} from "excalibur";
import type { UiSoundPlayer } from "../shared/audio.ts";
import type { InputReader } from "../shared/input.ts";
import { flushSceneQueries } from "../shared/poolable.ts";
import {
  createCrispCanvas,
  isPrimaryPointerButton,
  traceRoundedRect,
  UI_FONT_FAMILY,
} from "../shared/ui.ts";
import { drawXboxGlyph } from "../shared/xboxIcons.ts";
import {
  drawXboxBackdrop,
  drawXboxControllerEmblem,
  drawXboxWordmark,
  getShowcasePanelRect,
  XBOX_THEME,
} from "./brandArt.ts";

const START_BUTTON_WIDTH = 336;
const START_BUTTON_HEIGHT = 72;
const START_BUTTON_GLOW_PAD = 22;

function createSplashBackdropGraphic(width: number, height: number): Canvas {
  return createCrispCanvas({
    width,
    height,
    cache: true,
    draw: (ctx: CanvasRenderingContext2D) => {
      drawXboxBackdrop(ctx, width, height, {
        glowX: width * 0.33,
        glowY: height * 0.42,
        glowRadius: Math.max(width, height) * 0.42,
        secondaryGlowX: width * 0.72,
        secondaryGlowY: height * 0.78,
        secondaryGlowRadius: Math.max(width, height) * 0.32,
      });

      // Wide310x150Logo-inspired green-trimmed rounded showcase frame (aligned with XboxLoader)
      const {
        x: panelX,
        y: panelY,
        width: panelWidth,
        height: panelHeight,
      } = getShowcasePanelRect(width, height);

      // Subtle outer drop shadow for card elevation
      ctx.save();
      ctx.shadowColor = "rgba(0, 0, 0, 0.55)";
      ctx.shadowBlur = 32;
      ctx.shadowOffsetY = 12;
      traceRoundedRect(ctx, panelX, panelY, panelWidth, panelHeight, 28);
      const panelGrad = ctx.createLinearGradient(panelX, panelY, panelX, panelY + panelHeight);
      panelGrad.addColorStop(0, "rgba(20, 28, 40, 0.92)");
      panelGrad.addColorStop(1, "rgba(11, 15, 22, 0.96)");
      ctx.fillStyle = panelGrad;
      ctx.fill();
      ctx.restore();

      traceRoundedRect(ctx, panelX, panelY, panelWidth, panelHeight, 28);
      ctx.lineWidth = 3;
      ctx.strokeStyle = XBOX_THEME.greenBorder;
      ctx.stroke();

      // Subtle emerald top rim highlight
      const rimGrad = ctx.createLinearGradient(
        panelX + 48,
        panelY,
        panelX + panelWidth - 48,
        panelY,
      );
      rimGrad.addColorStop(0, "rgba(46, 194, 79, 0)");
      rimGrad.addColorStop(0.5, "rgba(90, 224, 119, 0.55)");
      rimGrad.addColorStop(1, "rgba(46, 194, 79, 0)");
      ctx.fillStyle = rimGrad;
      ctx.fillRect(panelX + 48, panelY + 1, panelWidth - 96, 2);

      // Controller emblem + two-tone wordmark (mirrors SplashScreen.scale-200.png)
      const centerY = panelY + panelHeight / 2;
      drawXboxControllerEmblem(ctx, panelX + 218, centerY, 1.32, {
        showAura: true,
        auraIntensity: 1.05,
        guideGlow: 0.75,
      });

      drawXboxWordmark(ctx, panelX + 392, centerY - 62, {
        titleSize: 54,
        lineGap: 62,
      });
    },
  });
}

function createGuidePulseGraphic(): Canvas {
  const size = 96;
  return createCrispCanvas({
    width: size,
    height: size,
    cache: true,
    draw: (ctx: CanvasRenderingContext2D) => {
      const half = size / 2;
      const halo = ctx.createRadialGradient(half, half, 4, half, half, half);
      halo.addColorStop(0, "rgba(90, 224, 119, 0.5)");
      halo.addColorStop(0.45, "rgba(46, 194, 79, 0.18)");
      halo.addColorStop(1, "rgba(46, 194, 79, 0)");
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(half, half, half, 0, Math.PI * 2);
      ctx.fill();
    },
  });
}

function createStartButtonGraphic(): Canvas {
  const canvasW = START_BUTTON_WIDTH + START_BUTTON_GLOW_PAD * 2;
  const canvasH = START_BUTTON_HEIGHT + START_BUTTON_GLOW_PAD * 2;

  return createCrispCanvas({
    width: canvasW,
    height: canvasH,
    cache: true,
    draw: (ctx: CanvasRenderingContext2D) => {
      const x = START_BUTTON_GLOW_PAD;
      const y = START_BUTTON_GLOW_PAD;
      const w = START_BUTTON_WIDTH;
      const h = START_BUTTON_HEIGHT;
      const radius = 16;

      // Soft Xbox emerald outer glow
      ctx.save();
      ctx.shadowColor = "rgba(46, 194, 79, 0.42)";
      ctx.shadowBlur = 20;
      ctx.shadowOffsetY = 2;
      traceRoundedRect(ctx, x, y, w, h, radius);
      const bgGrad = ctx.createLinearGradient(x, y, x, y + h);
      bgGrad.addColorStop(0, "#199429");
      bgGrad.addColorStop(0.55, XBOX_THEME.greenDark);
      bgGrad.addColorStop(1, "#0d640f");
      ctx.fillStyle = bgGrad;
      ctx.fill();
      ctx.restore();

      // Subtle glossy top highlight inside button
      ctx.save();
      traceRoundedRect(ctx, x + 2, y + 2, w - 4, h / 2 - 2, radius - 2);
      const shine = ctx.createLinearGradient(x, y, x, y + h / 2);
      shine.addColorStop(0, "rgba(255, 255, 255, 0.16)");
      shine.addColorStop(1, "rgba(255, 255, 255, 0)");
      ctx.fillStyle = shine;
      ctx.fill();
      ctx.restore();

      // Crisp emerald stroke
      traceRoundedRect(ctx, x, y, w, h, radius);
      ctx.lineWidth = 3;
      ctx.strokeStyle = XBOX_THEME.greenBright;
      ctx.stroke();

      // "Press (A) to Start" centered cleanly with inline Xbox (A) button icon
      const cy = y + h / 2;
      const prefix = "Press";
      const suffix = "to Start";
      ctx.font = `700 25px ${UI_FONT_FAMILY}`;
      const prefixW = ctx.measureText(prefix).width;
      const suffixW = ctx.measureText(suffix).width;
      const badgeRadius = 15;
      const gap = 12;
      const contentWidth = prefixW + gap + badgeRadius * 2 + gap + suffixW;
      let cursorX = x + (w - contentWidth) / 2;

      ctx.fillStyle = XBOX_THEME.text;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(prefix, cursorX, cy + 1);
      cursorX += prefixW + gap;

      drawXboxGlyph(ctx, "A", cursorX + badgeRadius, cy, badgeRadius * (28 / 12));
      cursorX += badgeRadius * 2 + gap;

      ctx.fillStyle = XBOX_THEME.text;
      ctx.fillText(suffix, cursorX, cy + 1);
    },
  });
}

export class SplashScene extends Scene {
  private started = false;
  private pulseTime = 0;
  private startButton: Actor | null = null;
  private guidePulseActor: Actor | null = null;
  private pointerPressedOnSplash = false;
  private pointerDownSub: Subscription | null = null;
  private pointerUpSub: Subscription | null = null;

  constructor(
    private readonly sharedInput: InputReader,
    private readonly sounds: UiSoundPlayer,
    private readonly onStart: () => void,
  ) {
    super();
  }

  private ensureVisuals(engine: Engine): void {
    if (this.startButton && this.guidePulseActor) {
      return;
    }

    const width = engine.drawWidth;
    const height = engine.drawHeight;

    const backdrop = new Actor({
      pos: vec(width / 2, height / 2),
      width,
      height,
      z: 0,
    });
    backdrop.graphics.use(createSplashBackdropGraphic(width, height));
    this.add(backdrop);

    // Lightweight animated halo layered right over the controller's Guide button
    const { x: panelX, y: panelY, height: panelHeight } = getShowcasePanelRect(width, height);
    const guideCenterX = panelX + 218;
    const guideCenterY = panelY + panelHeight / 2 - 22 * 1.32;

    const guidePulse = new Actor({
      pos: vec(guideCenterX, guideCenterY),
      z: 1,
    });
    guidePulse.graphics.use(createGuidePulseGraphic());
    guidePulse.graphics.opacity = 0.65;
    this.guidePulseActor = guidePulse;
    this.add(guidePulse);

    // Interactive pulsing Start CTA button
    const buttonY = panelY + panelHeight + 84;
    const button = new Actor({
      pos: vec(width / 2, buttonY),
      width: START_BUTTON_WIDTH,
      height: START_BUTTON_HEIGHT,
      z: 2,
    });
    button.graphics.use(createStartButtonGraphic());
    this.startButton = button;
    this.add(button);
  }

  override onInitialize(engine: Engine): void {
    this.ensureVisuals(engine);
  }

  override onActivate(context: SceneActivationContext<unknown>): void {
    this.ensureVisuals(context.engine);
    this.pointerDownSub?.close();
    this.pointerDownSub = null;
    this.pointerUpSub?.close();
    this.pointerUpSub = null;
    this.started = false;
    this.pointerPressedOnSplash = false;
    const pointers = context.engine.input.pointers.primary;
    this.pointerDownSub = pointers.on("down", (event) => {
      if (!isPrimaryPointerButton(event)) {
        return;
      }
      this.pointerPressedOnSplash = true;
    });
    this.pointerUpSub = pointers.on("up", (event) => {
      if (!isPrimaryPointerButton(event)) {
        return;
      }
      if (this.pointerPressedOnSplash) {
        this.pointerPressedOnSplash = false;
        this.triggerStart();
      }
    });
  }

  override onDeactivate(): void {
    this.pointerPressedOnSplash = false;
    this.pointerDownSub?.close();
    this.pointerDownSub = null;
    this.pointerUpSub?.close();
    this.pointerUpSub = null;
    this.startButton = null;
    this.guidePulseActor = null;
    this.clear(false);
    flushSceneQueries(this);
  }

  triggerStart(): void {
    if (this.started) {
      return;
    }
    this.started = true;
    this.sounds.unlock();
    this.sounds.playConfirm();
    this.onStart();
  }

  override onPreUpdate(_engine: Engine, elapsedMs: number): void {
    this.pulseTime += elapsedMs / 1000;
    const wave = Math.sin(this.pulseTime * 3.5);
    if (this.startButton) {
      const scale = 1 + wave * 0.02;
      this.startButton.scale.setTo(scale, scale);
    }
    if (this.guidePulseActor) {
      this.guidePulseActor.graphics.opacity = 0.5 + (wave * 0.5 + 0.5) * 0.45;
    }

    if (this.sharedInput.justPressed("confirm") || this.sharedInput.justPressed("pause")) {
      this.triggerStart();
    }
  }
}
