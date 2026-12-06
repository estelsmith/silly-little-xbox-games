import "./styles/main.css";
import { Color, DisplayMode, Engine, ImageFiltering, ImageSource } from "excalibur";
import { games } from "./games/registry.ts";
import { LauncherScene } from "./launcher/launcherScene.ts";
import { SplashScene } from "./launcher/splashScene.ts";
import { XboxLoader } from "./launcher/xboxLoader.ts";
import { UiSoundPlayer } from "./shared/audio.ts";
import { DebugRegistry, isDebugEnabled } from "./shared/debug.ts";
import { DebugPanel } from "./shared/debugPanel.ts";
import {
  getWebView2Host,
  parseHostInfoMessage,
  postHostReady,
  type HostBuildInfo,
  type WebView2MessageEvent,
} from "./shared/hostBridge.ts";
import { DEFAULT_DEADZONE, ExcaliburInput } from "./shared/input.ts";
import type { GameContext, GameModule } from "./shared/types.ts";
import { computeRenderPixelRatio } from "./shared/ui.ts";

const SPLASH_SCENE_KEY = "splash";
const LAUNCHER_SCENE_KEY = "launcher";
const LOGICAL_WIDTH = 1280;
const LOGICAL_HEIGHT = 720;

const getTargetPixelRatio = (): number =>
  typeof window !== "undefined"
    ? computeRenderPixelRatio(
        window.innerWidth,
        window.innerHeight,
        window.devicePixelRatio || 1,
        LOGICAL_WIDTH,
        LOGICAL_HEIGHT,
      )
    : 1;

const engine = new Engine({
  width: LOGICAL_WIDTH,
  height: LOGICAL_HEIGHT,
  displayMode: DisplayMode.FitScreen,
  backgroundColor: Color.fromHex("#0c0f14"),
  antialiasing: true,
  pixelRatio: getTargetPixelRatio(),
  physics: false,
  garbageCollection: {
    textureCollectInterval: 10_000,
  },
  suppressPlayButton: true,
});

if (typeof window !== "undefined") {
  window.addEventListener("resize", () => {
    const nextRatio = getTargetPixelRatio();
    if (Math.abs(engine.screen.pixelRatio - nextRatio) > 0.01) {
      engine.screen.pixelRatioOverride = nextRatio;
      engine.screen.applyResolutionAndViewport();
    }
  });
}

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
  const image = new ImageSource(game.previewImage, { filtering: ImageFiltering.Blended });
  previewImages.set(game.id, image);
  resourcesToPreload.push(image);
}

const loader = new XboxLoader(resourcesToPreload);

engine.addScene(
  SPLASH_SCENE_KEY,
  new SplashScene(input, sounds, () => {
    void engine.goToScene(LAUNCHER_SCENE_KEY);
  }),
);
const loadedGameScenes = new Set<string>();
const pendingGameLoads = new Map<string, Promise<void>>();

const gameContext: GameContext = {
  input,
  returnToLauncher,
  debug,
  getAudioContext: () => sounds.getAudioContext(),
  uiSounds: sounds,
};

async function launchGameModule(game: GameModule, targetEngine: Engine): Promise<void> {
  if (!loadedGameScenes.has(game.id)) {
    let pending = pendingGameLoads.get(game.id);
    if (!pending) {
      pending = Promise.resolve(game.createScene(gameContext))
        .then((scene) => {
          targetEngine.addScene(game.id, scene);
          loadedGameScenes.add(game.id);
        })
        .finally(() => {
          pendingGameLoads.delete(game.id);
        });
      pendingGameLoads.set(game.id, pending);
    }
    await pending;
  }
  await targetEngine.goToScene(game.id);
}

let hostBuildInfo: HostBuildInfo | null = null;
const initialHost = getWebView2Host();
if (initialHost) {
  initialHost.addEventListener("message", (event: WebView2MessageEvent) => {
    const parsed = parseHostInfoMessage(event.data);
    if (parsed) {
      hostBuildInfo = parsed;
    }
  });
}

engine.addScene(
  LAUNCHER_SCENE_KEY,
  new LauncherScene(
    games,
    input,
    previewImages,
    sounds,
    undefined,
    launchGameModule,
    () => hostBuildInfo,
  ),
);

void engine.start(loader).then(() => {
  const host = getWebView2Host();
  if (host) {
    postHostReady(host);
  }
  void engine.goToScene(SPLASH_SCENE_KEY);
});
