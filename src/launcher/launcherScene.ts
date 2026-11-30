import {
  Actor,
  Color,
  Font,
  FontUnit,
  ImageSource,
  Label,
  Rectangle,
  Scene,
  TextAlign,
  vec,
  type Engine,
} from "excalibur";
import { UiSoundPlayer } from "../shared/audio.ts";
import type { ExcaliburInput } from "../shared/input.ts";
import type { GameModule } from "../shared/types.ts";
import { moveSelection, validateGameRegistry } from "./navigation.ts";

const CARD_WIDTH = 360;
const CARD_HEIGHT = 310;
const CARD_GAP = 44;
const PREVIEW_WIDTH = 336;
const PREVIEW_HEIGHT = 189;
const GRID_COLUMNS = 3;

const COLOR_SURFACE = Color.fromHex("#171c26");
const COLOR_SURFACE_SELECTED = Color.fromHex("#1f2838");
const COLOR_BORDER = Color.fromHex("#2a3344");
const COLOR_XBOX_GREEN = Color.fromHex("#2ec24f");
const COLOR_TEXT = Color.fromHex("#f3f6fb");
const COLOR_MUTED = Color.fromHex("#9aa7bd");

interface CardVisual {
  readonly root: Actor;
  readonly background: Rectangle;
}

export class LauncherScene extends Scene {
  private selectedIndex = 0;
  private readonly cards: CardVisual[] = [];
  private statusLabel: Label | null = null;
  private lastGamepadConnected: boolean | null = null;

  constructor(
    private readonly games: readonly GameModule[],
    private readonly sharedInput: ExcaliburInput,
    private readonly previewImages: ReadonlyMap<string, ImageSource>,
    private readonly sounds: UiSoundPlayer,
  ) {
    super();
    validateGameRegistry(games);
  }

  override onInitialize(engine: Engine): void {
    const titleLabel = new Label({
      text: "Silly Little Xbox Games",
      pos: vec(72, 64),
      font: new Font({
        family: "Segoe UI, system-ui, sans-serif",
        size: 44,
        unit: FontUnit.Px,
        bold: true,
        color: COLOR_TEXT,
      }),
    });
    this.add(titleLabel);

    const subtitleLabel = new Label({
      text: "Select a game with your Xbox controller or keyboard & mouse",
      pos: vec(72, 118),
      font: new Font({
        family: "Segoe UI, system-ui, sans-serif",
        size: 20,
        unit: FontUnit.Px,
        color: COLOR_MUTED,
      }),
    });
    this.add(subtitleLabel);

    this.statusLabel = new Label({
      text: "Keyboard & Mouse",
      pos: vec(engine.drawWidth - 72, 78),
      font: new Font({
        family: "Segoe UI, system-ui, sans-serif",
        size: 18,
        unit: FontUnit.Px,
        bold: true,
        color: COLOR_MUTED,
        textAlign: TextAlign.Right,
      }),
    });
    this.add(this.statusLabel);

    const columns = Math.min(GRID_COLUMNS, Math.max(1, this.games.length));
    const totalWidth = columns * CARD_WIDTH + (columns - 1) * CARD_GAP;
    const startX = (engine.drawWidth - totalWidth) / 2 + CARD_WIDTH / 2;
    const startY = 340;

    for (let i = 0; i < this.games.length; i += 1) {
      const game = this.games[i];
      if (!game) {
        continue;
      }

      const col = i % columns;
      const row = Math.floor(i / columns);
      const x = startX + col * (CARD_WIDTH + CARD_GAP);
      const y = startY + row * (CARD_HEIGHT + CARD_GAP);

      const cardVisual = this.createCard(engine, game, i, x, y);
      this.cards.push(cardVisual);
      this.add(cardVisual.root);
    }

    const footerLabel = new Label({
      text: "D-Pad / Stick / Arrows: Navigate    |    A / Enter / Click: Play    |    Menu / Esc: Return to Launcher",
      pos: vec(engine.drawWidth / 2, engine.drawHeight - 44),
      font: new Font({
        family: "Segoe UI, system-ui, sans-serif",
        size: 18,
        unit: FontUnit.Px,
        color: COLOR_MUTED,
        textAlign: TextAlign.Center,
      }),
    });
    this.add(footerLabel);

    this.updateSelectionVisuals();
  }

  private createCard(
    engine: Engine,
    game: GameModule,
    index: number,
    x: number,
    y: number,
  ): CardVisual {
    const background = new Rectangle({
      width: CARD_WIDTH,
      height: CARD_HEIGHT,
      color: COLOR_SURFACE,
      strokeColor: COLOR_BORDER,
      lineWidth: 4,
    });

    const card = new Actor({
      pos: vec(x, y),
      width: CARD_WIDTH,
      height: CARD_HEIGHT,
    });
    card.graphics.use(background);

    const previewActor = new Actor({
      pos: vec(0, -CARD_HEIGHT / 2 + PREVIEW_HEIGHT / 2 + 12),
      width: PREVIEW_WIDTH,
      height: PREVIEW_HEIGHT,
    });

    const preloadedImage = this.previewImages.get(game.id);
    if (preloadedImage && preloadedImage.isLoaded) {
      const sprite = preloadedImage.toSprite();
      sprite.destSize = { width: PREVIEW_WIDTH, height: PREVIEW_HEIGHT };
      previewActor.graphics.use(sprite);
    } else {
      const imageSource = preloadedImage ?? new ImageSource(game.previewImage);
      void imageSource.load().then(() => {
        const sprite = imageSource.toSprite();
        sprite.destSize = { width: PREVIEW_WIDTH, height: PREVIEW_HEIGHT };
        previewActor.graphics.use(sprite);
      });
    }
    card.addChild(previewActor);

    const title = new Label({
      text: game.title,
      pos: vec(-CARD_WIDTH / 2 + 18, 66),
      font: new Font({
        family: "Segoe UI, system-ui, sans-serif",
        size: 26,
        unit: FontUnit.Px,
        bold: true,
        color: COLOR_TEXT,
      }),
    });
    card.addChild(title);

    const shortDesc =
      game.description.length > 46 ? `${game.description.slice(0, 43)}...` : game.description;
    const desc = new Label({
      text: shortDesc,
      pos: vec(-CARD_WIDTH / 2 + 18, 102),
      font: new Font({
        family: "Segoe UI, system-ui, sans-serif",
        size: 15,
        unit: FontUnit.Px,
        color: COLOR_MUTED,
      }),
    });
    card.addChild(desc);

    card.on("pointerenter", () => {
      if (this.selectedIndex !== index) {
        this.selectedIndex = index;
        this.updateSelectionVisuals();
        this.sounds.playMove();
      }
    });

    card.on("pointerup", () => {
      this.selectedIndex = index;
      this.launchSelectedGame(engine);
    });

    return { root: card, background };
  }

  private updateSelectionVisuals(): void {
    for (let i = 0; i < this.cards.length; i += 1) {
      const card = this.cards[i];
      if (!card) {
        continue;
      }
      const isSelected = i === this.selectedIndex;
      card.background.color = isSelected ? COLOR_SURFACE_SELECTED : COLOR_SURFACE;
      card.background.strokeColor = isSelected ? COLOR_XBOX_GREEN : COLOR_BORDER;
      card.background.lineWidth = isSelected ? 6 : 3;
      card.root.scale = isSelected ? vec(1.04, 1.04) : vec(1, 1);
    }
  }

  private launchSelectedGame(engine: Engine): void {
    const selected = this.games[this.selectedIndex];
    if (!selected) {
      return;
    }
    this.sounds.playConfirm();
    void engine.goToScene(selected.id);
  }

  override onPreUpdate(engine: Engine): void {
    const snapshot = this.sharedInput.getSnapshot();

    if (this.statusLabel && snapshot.gamepadConnected !== this.lastGamepadConnected) {
      this.lastGamepadConnected = snapshot.gamepadConnected;
      this.statusLabel.text = snapshot.gamepadConnected
        ? "Xbox Gamepad Connected"
        : "Keyboard & Mouse";
      this.statusLabel.font.color = snapshot.gamepadConnected ? COLOR_XBOX_GREEN : COLOR_MUTED;
    }

    const columns = Math.min(GRID_COLUMNS, Math.max(1, this.games.length));
    let nextIndex = this.selectedIndex;

    if (snapshot.justPressed.left) {
      nextIndex = moveSelection(this.selectedIndex, this.games.length, columns, "left");
    } else if (snapshot.justPressed.right) {
      nextIndex = moveSelection(this.selectedIndex, this.games.length, columns, "right");
    } else if (snapshot.justPressed.up) {
      nextIndex = moveSelection(this.selectedIndex, this.games.length, columns, "up");
    } else if (snapshot.justPressed.down) {
      nextIndex = moveSelection(this.selectedIndex, this.games.length, columns, "down");
    }

    if (nextIndex !== this.selectedIndex) {
      this.selectedIndex = nextIndex;
      this.updateSelectionVisuals();
      this.sounds.playMove();
    }

    if (snapshot.justPressed.confirm) {
      this.launchSelectedGame(engine);
    }
  }
}
