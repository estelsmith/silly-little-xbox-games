import "./styles/main.css";
import { Color, DisplayMode, Engine } from "excalibur";
import { games } from "./games/registry.ts";
import { LauncherScene } from "./launcher/launcherScene.ts";
import { ExcaliburInput } from "./shared/input.ts";

const LAUNCHER_SCENE_KEY = "launcher";

const engine = new Engine({
  width: 1280,
  height: 720,
  displayMode: DisplayMode.FitScreen,
  backgroundColor: Color.fromHex("#0c0f14"),
  antialiasing: true,
  suppressPlayButton: true,
});

const input = new ExcaliburInput(engine);

engine.on("preupdate", () => {
  input.poll();
});

const returnToLauncher = (): void => {
  void engine.goToScene(LAUNCHER_SCENE_KEY);
};

engine.addScene(LAUNCHER_SCENE_KEY, new LauncherScene(games, input));

for (const game of games) {
  engine.addScene(
    game.id,
    game.createScene({
      input,
      returnToLauncher,
    }),
  );
}

void engine.start().then(() => {
  void engine.goToScene(LAUNCHER_SCENE_KEY);
});
