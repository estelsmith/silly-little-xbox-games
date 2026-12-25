/** Owns every layer of the interface and decides which of them the current state calls for. */
import type { Scene } from "excalibur";
import type { GameState, PartKind, SimEvent, UiInput } from "../contracts.ts";
import { BuildScreen } from "./buildScreen.ts";
import { ChartScreen } from "./chartScreen.ts";
import { CrewCards } from "./crewCards.ts";
import { HarbourScreen, type StallId } from "./harbourScreen.ts";
import { Purse, RaftHud, WashingLine } from "./hud.ts";
import { isPlayPhase, Notices } from "./notices.ts";
import { OddityScreen } from "./oddityScreen.ts";
import { ResultScreen } from "./resultScreen.ts";
import type { PaperLayer, PaperScreen, UiContext, UiDeps } from "./screen.ts";
import { ShoreHud } from "./shoreHud.ts";
import { TitleScreen } from "./titleScreen.ts";

export type { UiDeps } from "./screen.ts";

export class UiRoot {
  private readonly title: TitleScreen;
  private readonly chart: ChartScreen;
  private readonly oddity: OddityScreen;
  private readonly harbour: HarbourScreen;
  private readonly result: ResultScreen;
  private readonly builder: BuildScreen;
  private readonly crew: CrewCards;
  private readonly raftHud: RaftHud;
  private readonly shoreHud: ShoreHud;
  private readonly line: WashingLine;
  private readonly purse: Purse;
  private readonly notices: Notices;
  private readonly screens: readonly PaperScreen[];
  private readonly layers: readonly PaperLayer[];
  private suspended = false;
  private still = false;

  constructor(scene: Scene, deps: UiDeps) {
    const context: UiContext = { scene, deps, isLive: () => !this.suspended };
    this.title = new TitleScreen(context);
    this.chart = new ChartScreen(context);
    this.oddity = new OddityScreen(context);
    this.harbour = new HarbourScreen(context);
    this.result = new ResultScreen(context);
    this.builder = new BuildScreen(context);
    this.crew = new CrewCards(context);
    this.raftHud = new RaftHud(context);
    this.shoreHud = new ShoreHud(context);
    this.line = new WashingLine(context);
    this.purse = new Purse(context);
    this.notices = new Notices(context);
    this.screens = [
      this.title,
      this.chart,
      this.oddity,
      this.harbour,
      this.result,
      this.builder,
      this.crew,
    ];
    this.layers = [
      this.raftHud,
      this.shoreHud,
      this.line,
      ...this.screens,
      this.purse,
      this.notices,
    ];
  }

  build(): void {
    for (const layer of this.layers) {
      layer.build();
    }
  }

  private screenFor(state: GameState): PaperScreen | null {
    if (state.overlay === "build") {
      return this.builder;
    }
    if (state.overlay === "crew") {
      return this.crew;
    }
    switch (state.phase) {
      case "title":
        return this.title;
      case "chart":
        return this.chart;
      case "oddity":
        return this.oddity;
      case "harbour":
        return this.harbour;
      case "result":
        return this.result;
      default:
        return null;
    }
  }

  /** Shows what belongs on screen and hides the rest. Hides first, to hand bitmaps back. */
  private arrange(state: GameState): PaperScreen | null {
    const active = this.screenFor(state);
    for (const screen of this.screens) {
      if (screen !== active) {
        screen.setVisible(false);
      }
    }
    const { overlay, phase } = state;
    const playing = isPlayPhase(phase) && overlay === "none";
    const ashore = phase === "brawl" || phase === "dig";
    this.raftHud.setVisible(playing && !ashore);
    this.shoreHud.setVisible(playing && ashore);
    this.line.setVisible(playing);
    this.purse.setVisible(
      overlay === "build" ||
        (overlay === "none" &&
          (phase === "sailing" ||
            phase === "dig" ||
            phase === "chart" ||
            phase === "harbour" ||
            phase === "oddity")),
    );
    active?.setVisible(true);
    return active;
  }

  /** Returns true when a layer used cancel, so the scene must not treat Escape as pause. */
  handleInput(input: Readonly<UiInput>, state: GameState): boolean {
    if (this.suspended) {
      return false;
    }
    const active = this.arrange(state);
    if (!active) {
      return false;
    }
    active.sync(state);
    return active.handleInput(input, state);
  }

  sync(state: GameState, viewDtSec: number): void {
    const active = this.arrange(state);
    if (!this.still) {
      this.notices.step(viewDtSec);
      this.raftHud.step(viewDtSec);
    }
    this.raftHud.sync(state);
    this.shoreHud.sync(state);
    this.line.sync(state);
    this.purse.sync(state);
    this.notices.sync(state);
    if (active) {
      active.sync(state);
      if (this.still) {
        active.settle();
      } else {
        active.animate(viewDtSec);
      }
    }
    if (this.still) {
      this.raftHud.settle();
    }
  }

  handleEvents(events: readonly SimEvent[], state: GameState): void {
    if (events.length === 0) {
      return;
    }
    if (state.overlay === "build") {
      for (const event of events) {
        if (event.type === "refused") {
          this.builder.refuse(event.problem);
        }
      }
    }
    this.notices.handleEvents(events, state);
  }

  /** True when Escape/B should close something here instead of pausing. */
  hasClosableLayer(state: GameState): boolean {
    return (
      state.overlay !== "none" ||
      state.phase === "title" ||
      state.phase === "result" ||
      (state.phase === "harbour" && this.harbour.hasOpenStall)
    );
  }

  /** Moves the focus of whichever screen was last shown. */
  setFocus(index: number): void {
    this.active()?.setFocus(index);
  }

  getFocus(): number {
    return this.active()?.getFocus() ?? 0;
  }

  private active(): PaperScreen | undefined {
    return this.screens.find((screen) => screen.visible);
  }

  setBuildCursor(kind: PartKind, col: number, row: number): void {
    this.builder.setCursor(kind, col, row);
  }

  /** Opens a harbour stall, or closes them all with null. For the debug panel and screenshots. */
  openStall(stall: StallId | null): void {
    this.harbour.openStall(stall);
  }

  /** While true nothing here reacts: use it under the pause overlay and the debug panel. */
  setSuspended(suspended: boolean): void {
    if (suspended !== this.suspended) {
      this.suspended = suspended;
      this.resetPointers();
    }
  }

  /** Ends all small motions and holds notices still, for screenshots. */
  setStill(still: boolean): void {
    this.still = still;
  }

  clearNotices(): void {
    this.notices.clear();
  }

  resetPointers(): void {
    for (const layer of this.layers) {
      layer.resetPointers();
    }
  }

  /** Drops every handler and bitmap. Call `scene.clear(false)` afterwards, then build a new root. */
  dispose(): void {
    for (const layer of this.layers) {
      layer.dispose();
    }
  }
}
