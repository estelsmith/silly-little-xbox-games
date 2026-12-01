import {
  Actor,
  BaseAlign,
  Color,
  Font,
  FontUnit,
  Label,
  Rectangle,
  Scene,
  TextAlign,
  vec,
  type Engine,
  type SceneActivationContext,
  type Subscription,
} from "excalibur";
import type { UiSoundPlayer } from "../shared/audio.ts";
import type { InputReader } from "../shared/input.ts";

const COLOR_TEXT = Color.fromHex("#f3f6fb");
const COLOR_MUTED = Color.fromHex("#9aa7bd");
const COLOR_XBOX_GREEN = Color.fromHex("#2ec24f");
const COLOR_XBOX_GREEN_DARK = Color.fromHex("#107c10");

export class SplashScene extends Scene {
  private started = false;
  private pulseTime = 0;
  private startButton: Actor | null = null;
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

  override onInitialize(engine: Engine): void {
    const title = new Label({
      text: "Silly Little Xbox Games",
      pos: vec(engine.drawWidth / 2, engine.drawHeight / 2 - 70),
      font: new Font({
        family: "Segoe UI, system-ui, sans-serif",
        size: 64,
        unit: FontUnit.Px,
        bold: true,
        color: COLOR_TEXT,
        textAlign: TextAlign.Center,
      }),
    });
    this.add(title);

    const subtitle = new Label({
      text: "Gamepad + Keyboard & Mouse Ready",
      pos: vec(engine.drawWidth / 2, engine.drawHeight / 2 - 6),
      font: new Font({
        family: "Segoe UI, system-ui, sans-serif",
        size: 24,
        unit: FontUnit.Px,
        color: COLOR_MUTED,
        textAlign: TextAlign.Center,
      }),
    });
    this.add(subtitle);

    const button = new Actor({
      pos: vec(engine.drawWidth / 2, engine.drawHeight / 2 + 92),
      width: 420,
      height: 68,
    });
    button.graphics.use(
      new Rectangle({
        width: 420,
        height: 68,
        color: COLOR_XBOX_GREEN_DARK,
        strokeColor: COLOR_XBOX_GREEN,
        lineWidth: 4,
      }),
    );

    const prompt = new Label({
      text: "Press A, Enter, or Click to Start",
      pos: vec(0, 0),
      font: new Font({
        family: "Segoe UI, system-ui, sans-serif",
        size: 24,
        unit: FontUnit.Px,
        bold: true,
        color: COLOR_TEXT,
        textAlign: TextAlign.Center,
        baseAlign: BaseAlign.Middle,
      }),
    });
    button.addChild(prompt);

    this.startButton = button;
    this.add(button);
  }

  override onActivate(context: SceneActivationContext<unknown>): void {
    this.started = false;
    this.pointerPressedOnSplash = false;
    const pointers = context.engine.input.pointers.primary;
    this.pointerDownSub = pointers.on("down", () => {
      this.pointerPressedOnSplash = true;
    });
    this.pointerUpSub = pointers.on("up", () => {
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
    if (this.startButton) {
      const scale = 1 + Math.sin(this.pulseTime * 3.5) * 0.025;
      this.startButton.scale = vec(scale, scale);
    }

    if (this.sharedInput.justPressed("confirm") || this.sharedInput.justPressed("pause")) {
      this.triggerStart();
    }
  }
}
