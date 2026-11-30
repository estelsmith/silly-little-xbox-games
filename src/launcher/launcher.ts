import { InputManager } from "../shared/input.ts";
import type { GameModule } from "../shared/types.ts";
import { moveSelection, validateGameRegistry } from "./navigation.ts";

export class GameLauncher {
  private readonly input = new InputManager();
  private readonly games: readonly GameModule[];
  private selectedIndex = 0;
  private activeGame: GameModule | null = null;
  private rafId: number | null = null;
  private lastGamepadConnected: boolean | null = null;

  private readonly root: HTMLElement;
  private readonly launcherView: HTMLElement;
  private readonly gameStage: HTMLElement;
  private readonly statusBadge: HTMLElement;
  private readonly gridElement: HTMLElement;
  private readonly cardElements: HTMLButtonElement[] = [];

  constructor(container: HTMLElement, games: readonly GameModule[]) {
    validateGameRegistry(games);
    this.games = games;
    this.root = container;

    this.root.innerHTML = "";

    this.launcherView = document.createElement("div");
    this.launcherView.className = "launcher";

    const header = document.createElement("header");
    header.className = "launcher-header";

    const titleGroup = document.createElement("div");
    const heading = document.createElement("h1");
    heading.className = "launcher-title";
    heading.textContent = "Silly Little Xbox Games";

    const subtitle = document.createElement("p");
    subtitle.className = "launcher-subtitle";
    subtitle.textContent = "Pick a game with your Xbox controller or keyboard & mouse";

    titleGroup.append(heading, subtitle);

    this.statusBadge = document.createElement("div");
    this.statusBadge.className = "input-status";
    this.statusBadge.textContent = "Keyboard & Mouse";

    header.append(titleGroup, this.statusBadge);

    this.gridElement = document.createElement("main");
    this.gridElement.className = "game-grid";
    this.gridElement.setAttribute("aria-label", "Available Games");

    for (let i = 0; i < this.games.length; i += 1) {
      const game = this.games[i];
      if (!game) {
        continue;
      }
      const card = this.createGameCard(game, i);
      this.cardElements.push(card);
      this.gridElement.append(card);
    }

    const footer = document.createElement("footer");
    footer.className = "launcher-footer";
    footer.innerHTML = `
      <span class="hint"><kbd>D-Pad</kbd> / <kbd>Stick</kbd> / <kbd>Arrows</kbd> Navigate</span>
      <span class="hint"><kbd>A</kbd> / <kbd>Enter</kbd> / <kbd>Click</kbd> Play</span>
      <span class="hint"><kbd>Menu</kbd> / <kbd>Esc</kbd> Return to Launcher</span>
    `;

    this.launcherView.append(header, this.gridElement, footer);

    this.gameStage = document.createElement("div");
    this.gameStage.className = "game-stage hidden";

    this.root.append(this.launcherView, this.gameStage);

    this.updateSelectionUI();
    this.startLoop();
  }

  private createGameCard(game: GameModule, index: number): HTMLButtonElement {
    const card = document.createElement("button");
    card.type = "button";
    card.className = "game-card";
    card.dataset["gameId"] = game.id;

    const previewWrapper = document.createElement("div");
    previewWrapper.className = "game-card-preview";

    const img = document.createElement("img");
    img.src = game.previewImage;
    img.alt = `${game.title} preview`;
    img.className = "game-card-image";
    previewWrapper.append(img);

    const body = document.createElement("div");
    body.className = "game-card-body";

    const title = document.createElement("h2");
    title.className = "game-card-title";
    title.textContent = game.title;

    const description = document.createElement("p");
    description.className = "game-card-description";
    description.textContent = game.description;

    body.append(title, description);
    card.append(previewWrapper, body);

    card.addEventListener("mouseenter", () => {
      if (this.activeGame === null) {
        this.selectedIndex = index;
        this.updateSelectionUI();
      }
    });

    card.addEventListener("focus", () => {
      if (this.activeGame === null) {
        this.selectedIndex = index;
        this.updateSelectionUI();
      }
    });

    card.addEventListener("click", () => {
      this.launchGame(index);
    });

    return card;
  }

  private getGridColumns(): number {
    const style = window.getComputedStyle(this.gridElement);
    const cols = style.gridTemplateColumns.split(" ").filter((part) => part.trim().length > 0).length;
    return Math.max(1, cols);
  }

  private updateSelectionUI(): void {
    for (let i = 0; i < this.cardElements.length; i += 1) {
      const card = this.cardElements[i];
      if (!card) {
        continue;
      }
      const isSelected = i === this.selectedIndex;
      card.classList.toggle("is-selected", isSelected);
      card.setAttribute("aria-pressed", String(isSelected));
      if (isSelected && this.activeGame === null) {
        card.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" });
      }
    }
  }

  private launchGame(index: number): void {
    const game = this.games[index];
    if (!game || this.activeGame !== null) {
      return;
    }

    this.activeGame = game;
    this.launcherView.classList.add("hidden");
    this.gameStage.classList.remove("hidden");
    this.gameStage.innerHTML = "";

    game.mount(this.gameStage, {
      input: this.input,
      exitToLauncher: () => {
        this.exitActiveGame();
      },
    });
  }

  private exitActiveGame(): void {
    if (this.activeGame === null) {
      return;
    }

    this.activeGame.unmount();
    this.activeGame = null;
    this.gameStage.innerHTML = "";
    this.gameStage.classList.add("hidden");
    this.launcherView.classList.remove("hidden");
    this.updateSelectionUI();
  }

  private startLoop(): void {
    const tick = (): void => {
      const snapshot = this.input.poll();

      if (snapshot.gamepadConnected !== this.lastGamepadConnected) {
        this.lastGamepadConnected = snapshot.gamepadConnected;
        this.statusBadge.textContent = snapshot.gamepadConnected
          ? "Xbox Gamepad Connected"
          : "Keyboard & Mouse";
        this.statusBadge.classList.toggle("is-gamepad", snapshot.gamepadConnected);
      }

      if (this.activeGame === null) {
        const columns = this.getGridColumns();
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
          this.updateSelectionUI();
        }

        if (snapshot.justPressed.confirm) {
          this.launchGame(this.selectedIndex);
        }
      } else if (snapshot.justPressed.pause) {
        this.exitActiveGame();
      }

      this.rafId = window.requestAnimationFrame(tick);
    };

    this.rafId = window.requestAnimationFrame(tick);
  }

  destroy(): void {
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.exitActiveGame();
    this.input.destroy();
  }
}
