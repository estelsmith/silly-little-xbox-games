import "./styles/main.css";
import { Color, DisplayMode, Engine, ImageSource, Loader } from "excalibur";
import { games } from "./games/registry.ts";
import { LauncherScene } from "./launcher/launcherScene.ts";
import { SplashScene } from "./launcher/splashScene.ts";
import { UiSoundPlayer } from "./shared/audio.ts";
import { DebugRegistry, isDebugEnabled } from "./shared/debug.ts";
import { DebugPanel } from "./shared/debugPanel.ts";
import { requestAppFullscreen } from "./shared/fullscreen.ts";
import { getWebView2Host, isXboxHostApp, postHostReady } from "./shared/hostBridge.ts";
import { DEFAULT_DEADZONE, ExcaliburInput } from "./shared/input.ts";

const SPLASH_SCENE_KEY = "splash";
const LAUNCHER_SCENE_KEY = "launcher";

const engine = new Engine({
  width: 1280,
  height: 720,
  displayMode: DisplayMode.FitScreen,
  backgroundColor: Color.fromHex("#0c0f14"),
  antialiasing: true,
  pixelRatio: typeof window !== "undefined" ? Math.min(window.devicePixelRatio || 1, 1.5) : 1,
  garbageCollection: {
    textureCollectInterval: 10_000,
  },
  suppressPlayButton: true,
});

const debugEnabled = isDebugEnabled();
const debug = debugEnabled ? new DebugRegistry() : undefined;
const debugPanel = debug ? new DebugPanel(debug) : undefined;

const input = new ExcaliburInput(
  engine,
  DEFAULT_DEADZONE,
  debugPanel ? (target) => debugPanel.containsTarget(target) : undefined,
);
const sounds = new UiSoundPlayer();

if (debug && debugPanel) {
  window.__GAME_DEBUG__ = {
    getScene: () => debug.getScene(),
    getActive: () => debug.getActive(),
    getState: () => debug.getState(),
    invoke: (controlId: string, value?: unknown) => debug.invoke(controlId, value),
    isPanelOpen: () => debugPanel.isOpen(),
    setPanelOpen: (open: boolean) => {
      debugPanel.setOpen(open);
    },
    togglePanel: () => {
      debugPanel.toggle();
    },
  };
}

const unlockAudio = (): void => {
  sounds.unlock();
  if (sounds.isUnlocked) {
    window.removeEventListener("pointerdown", unlockAudio);
    window.removeEventListener("keydown", unlockAudio);
  }
};
window.addEventListener("pointerdown", unlockAudio, { passive: true });
window.addEventListener("keydown", unlockAudio, { passive: true });

engine.on("preupdate", () => {
  input.poll();
  if (debug && engine.currentSceneName) {
    debug.setScene(engine.currentSceneName);
  }
});

const returnToLauncher = (): void => {
  sounds.playBack();
  void engine.goToScene(LAUNCHER_SCENE_KEY);
};

const previewImages = new Map<string, ImageSource>();
const resourcesToPreload: ImageSource[] = [];

for (const game of games) {
  const image = new ImageSource(game.previewImage);
  previewImages.set(game.id, image);
  resourcesToPreload.push(image);
}

const loader = new Loader(resourcesToPreload);
loader.backgroundColor = "#0c0f14";
loader.loadingBarColor = Color.fromHex("#2ec24f");
loader.suppressPlayButton = true;

engine.addScene(
  SPLASH_SCENE_KEY,
  new SplashScene(input, sounds, () => {
    // Only request fullscreen when not already in Xbox Edge Gamepad Mode or the UWP host app,
    // because a fullscreen transition kicks Edge out of "Use game controls".
    if (!input.getSnapshot().gamepadConnected && !isXboxHostApp()) {
      void requestAppFullscreen();
    }
    void engine.goToScene(LAUNCHER_SCENE_KEY);
  }),
);
engine.addScene(
  LAUNCHER_SCENE_KEY,
  new LauncherScene(games, input, previewImages, sounds, () => {
    if (!input.getSnapshot().gamepadConnected && !isXboxHostApp()) {
      void requestAppFullscreen();
    }
  }),
);

for (const game of games) {
  engine.addScene(
    game.id,
    game.createScene({
      input,
      returnToLauncher,
      debug,
    }),
  );
}

void engine.start(loader).then(() => {
  const host = getWebView2Host();
  if (host) {
    postHostReady(host);
  }
  void engine.goToScene(SPLASH_SCENE_KEY);
});
