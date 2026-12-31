import "./styles/main.css";
import { Color, DisplayMode, Engine, FontCache, ImageFiltering, ImageSource } from "excalibur";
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
import { DEFAULT_DEADZONE, SharedInput } from "./shared/input.ts";
import { GameRuntimeShell } from "./shared/runtimeShell.ts";
import type { GameModule } from "./shared/types.ts";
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

const debugEnabled = isDebugEnabled();
const debug = debugEnabled ? new DebugRegistry() : undefined;
const debugPanel = debug ? new DebugPanel(debug) : undefined;

const input = new SharedInput(
  DEFAULT_DEADZONE,
  debugPanel ? (target) => debugPanel.containsTarget(target) : undefined,
);
const sounds = new UiSoundPlayer();

const customGameHost = document.createElement("div");
customGameHost.id = "custom-game-host";
document.body.appendChild(customGameHost);

interface ExcaliburGarbageCollectorLike {
  readonly isRunning: boolean;
  forceCollectAll(): void;
  stop(): void;
  start(): void;
}

function getEngineGarbageCollector(target: Engine): ExcaliburGarbageCollectorLike | undefined {
  return (target as unknown as { _garbageCollector?: ExcaliburGarbageCollectorLike })
    ._garbageCollector;
}

const runtimeShell = new GameRuntimeShell({
  engine,
  input,
  launcherSceneKey: LAUNCHER_SCENE_KEY,
  hostContainer: customGameHost,
  debug,
  getAudioContext: () => sounds.getAudioContext(),
  uiSounds: sounds,
  onSuspend: () => {
    engine.browser.pause();
    FontCache.clearCache();
    const gc = getEngineGarbageCollector(engine);
    gc?.forceCollectAll();
    gc?.stop();
    engine.canvas.width = 1;
    engine.canvas.height = 1;
  },
  onResume: () => {
    engine.browser.resume();
    engine.screen.pixelRatioOverride = getTargetPixelRatio();
    engine.screen.applyResolutionAndViewport();
    const gc = getEngineGarbageCollector(engine);
    if (gc && !gc.isRunning) {
      gc.start();
    }
  },
});

if (typeof window !== "undefined") {
  window.addEventListener("resize", () => {
    if (runtimeShell.isCustomRuntimeActive()) {
      return;
    }
    const nextRatio = getTargetPixelRatio();
    if (Math.abs(engine.screen.pixelRatio - nextRatio) > 0.01) {
      engine.screen.pixelRatioOverride = nextRatio;
      engine.screen.applyResolutionAndViewport();
    }
  });
}

const debugSmokeEnabled = import.meta.env.DEV || import.meta.env.VITE_ENABLE_DEBUG === "true";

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
    ...(debugSmokeEnabled
      ? {
          launchBabylonSmokeTest: async () => {
            const { createBabylonSmokeModule } = await import("./shared/babylonSmokeScene.ts");
            await runtimeShell.launch(createBabylonSmokeModule());
          },
          launchPerfSuite: async (options?: { readonly fastMode?: boolean }) => {
            const { createPerfSuiteModule } = await import("./shared/perfSuite/index.ts");
            await runtimeShell.launch(
              createPerfSuiteModule({
                getHostBuildInfo: () => hostBuildInfo,
                fastMode: options?.fastMode === true,
              }),
            );
          },
        }
      : {}),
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
  if (runtimeShell.isCustomRuntimeActive()) {
    return;
  }
  input.poll();
  if (debug && engine.currentSceneName) {
    debug.setScene(engine.currentSceneName);
  }
});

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
    void engine.goToScene(LAUNCHER_SCENE_KEY).then(() => {
      if (engine.currentSceneName === LAUNCHER_SCENE_KEY) {
        engine.removeScene(SPLASH_SCENE_KEY);
      }
    });
  }),
);

async function launchGameModule(game: GameModule): Promise<void> {
  await runtimeShell.launch(game);
}

let hostBuildInfo: HostBuildInfo | null = null;
const initialHost = getWebView2Host();
if (initialHost) {
  const handleHostInfoMessage = (event: WebView2MessageEvent): void => {
    const parsed = parseHostInfoMessage(event.data);
    if (parsed) {
      hostBuildInfo = parsed;
      initialHost.removeEventListener("message", handleHostInfoMessage);
    }
  };
  initialHost.addEventListener("message", handleHostInfoMessage);
}

async function launchPerfSuiteModule(): Promise<void> {
  const { createPerfSuiteModule } = await import("./shared/perfSuite/index.ts");
  await runtimeShell.launch(
    createPerfSuiteModule({
      getHostBuildInfo: () => hostBuildInfo,
    }),
  );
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
    undefined,
    launchPerfSuiteModule,
  ),
);

void engine.start(loader).then(() => {
  const host = getWebView2Host();
  if (host) {
    postHostReady(host);
  }
  void engine.goToScene(SPLASH_SCENE_KEY);
});
