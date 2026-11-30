import "./styles/main.css";
import { games } from "./games/registry.ts";
import { GameLauncher } from "./launcher/launcher.ts";

const appContainer = document.getElementById("app");
if (!appContainer) {
  throw new Error("Missing #app container element.");
}

new GameLauncher(appContainer, games);
