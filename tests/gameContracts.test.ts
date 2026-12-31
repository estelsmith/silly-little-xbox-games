import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { Scene, type Engine, type SceneActivationContext } from "excalibur";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { games } from "../src/games/registry.ts";
import { DebugRegistry } from "../src/shared/debug.ts";
import { createEmptyActionMap, type InputReader } from "../src/shared/input.ts";
import { isCustomGameModule, type GameModule } from "../src/shared/types.ts";
import { installCanvasMock } from "./helpers/canvasMock.ts";

vi.mock("@babylonjs/core/Engines/engine", () => ({
  Engine: class HeadlessBabylonEngine extends NullEngine {},
}));

interface MockAudioParam {
  value: number;
  setValueAtTime: ReturnType<typeof vi.fn>;
  linearRampToValueAtTime: ReturnType<typeof vi.fn>;
  exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
  setTargetAtTime: ReturnType<typeof vi.fn>;
  cancelScheduledValues: ReturnType<typeof vi.fn>;
}

function makeAudioParam(initial = 1): MockAudioParam {
  const param: MockAudioParam = {
    value: initial,
    setValueAtTime: vi.fn((val: number) => {
      param.value = val;
    }),
    linearRampToValueAtTime: vi.fn((val: number) => {
      param.value = val;
    }),
    exponentialRampToValueAtTime: vi.fn((val: number) => {
      param.value = val;
    }),
    setTargetAtTime: vi.fn((val: number) => {
      param.value = val;
    }),
    cancelScheduledValues: vi.fn(),
  };
  return param;
}

function createSharedAudioContextSpy(): {
  readonly context: AudioContext;
  readonly close: ReturnType<typeof vi.fn>;
} {
  const close = vi.fn(() => Promise.resolve());
  const makeNode = () => ({
    connect: vi.fn(),
    disconnect: vi.fn(),
  });

  const context = {
    state: "running" as AudioContextState,
    currentTime: 1.0,
    sampleRate: 44100,
    destination: makeNode(),
    close,
    resume: vi.fn(() => Promise.resolve()),
    suspend: vi.fn(() => Promise.resolve()),
    decodeAudioData: vi.fn(() =>
      Promise.resolve({
        duration: 0.25,
        length: 11025,
        sampleRate: 44100,
        numberOfChannels: 2,
        getChannelData: () => new Float32Array(11025),
        copyFromChannel: vi.fn(),
        copyToChannel: vi.fn(),
      }),
    ),
    createGain: vi.fn(() => ({
      ...makeNode(),
      gain: makeAudioParam(1),
    })),
    createOscillator: vi.fn(() => ({
      ...makeNode(),
      type: "sine",
      frequency: makeAudioParam(440),
      detune: makeAudioParam(0),
      onended: null,
      start: vi.fn(),
      stop: vi.fn(),
    })),
    createBufferSource: vi.fn(() => ({
      ...makeNode(),
      buffer: null,
      loop: false,
      loopStart: 0,
      loopEnd: 0,
      playbackRate: makeAudioParam(1),
      detune: makeAudioParam(0),
      onended: null,
      start: vi.fn(),
      stop: vi.fn(),
    })),
    createBiquadFilter: vi.fn(() => ({
      ...makeNode(),
      type: "lowpass",
      frequency: makeAudioParam(20000),
      Q: makeAudioParam(1),
      gain: makeAudioParam(0),
      detune: makeAudioParam(0),
    })),
    createDynamicsCompressor: vi.fn(() => ({
      ...makeNode(),
      threshold: makeAudioParam(-24),
      knee: makeAudioParam(30),
      ratio: makeAudioParam(12),
      attack: makeAudioParam(0.003),
      release: makeAudioParam(0.25),
    })),
    createWaveShaper: vi.fn(() => ({
      ...makeNode(),
      curve: null,
      oversample: "none",
    })),
    createConvolver: vi.fn(() => ({
      ...makeNode(),
      buffer: null,
      normalize: true,
    })),
    createStereoPanner: vi.fn(() => ({
      ...makeNode(),
      pan: makeAudioParam(0),
    })),
    createDelay: vi.fn(() => ({
      ...makeNode(),
      delayTime: makeAudioParam(0),
    })),
    createChannelMerger: vi.fn(() => makeNode()),
    createChannelSplitter: vi.fn(() => makeNode()),
    createBuffer: vi.fn((channels: number, length: number, sampleRate: number) => {
      const data = Array.from({ length: channels }, () => new Float32Array(length));
      return {
        numberOfChannels: channels,
        length,
        sampleRate,
        duration: length / sampleRate,
        getChannelData: (ch: number) => data[ch] ?? new Float32Array(length),
        copyFromChannel: vi.fn(),
        copyToChannel: vi.fn(),
      };
    }),
  } as unknown as AudioContext;

  return { context, close };
}

function collectGameSourceFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectGameSourceFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts")) {
      results.push(fullPath);
    }
  }
  return results;
}

function stripComments(source: string): string {
  const withoutBlockComments = source.replace(/\/\*[\s\S]*?\*\//g, "");
  return withoutBlockComments.replace(/(^|[^:])\/\/.*$/gm, "$1");
}

function createMockInput(): InputReader {
  return {
    getSnapshot: () => ({
      held: createEmptyActionMap(),
      justPressed: createEmptyActionMap(),
      moveX: 0,
      moveY: 0,
      aimX: 0,
      aimY: 0,
      gamepadConnected: false,
    }),
    isHeld: () => false,
    justPressed: () => false,
  };
}

describe("Game Module Contracts", () => {
  let restoreCanvas: () => void;

  beforeAll(() => {
    restoreCanvas = installCanvasMock();
  });

  afterAll(() => {
    restoreCanvas();
  });

  it("registers every game module under src/games/*/index.ts in src/games/registry.ts", () => {
    const discovered = import.meta.glob("../src/games/*/index.ts");
    const diskGameIds = Object.keys(discovered)
      .map((filePath) => /\/games\/([^/]+)\/index\.ts$/.exec(filePath)?.[1] ?? "")
      .filter((id) => id.length > 0)
      .sort();

    const registeredIds = games.map((g) => g.id).sort();
    expect(registeredIds).toEqual(diskGameIds);
  });

  it("forbids backdrop-filter in live game overlays and styles across src/games/**/*.ts", () => {
    const gamesRoot = fileURLToPath(new URL("../src/games", import.meta.url));
    const sourceFiles = collectGameSourceFiles(gamesRoot);
    expect(sourceFiles.length).toBeGreaterThan(0);

    const violations: string[] = [];
    for (const filePath of sourceFiles) {
      const code = stripComments(readFileSync(filePath, "utf8"));
      if (/(?:-webkit-)?backdrop-filter\s*:|\b(?:webkit)?backdropFilter\b/i.test(code)) {
        violations.push(path.relative(gamesRoot, filePath));
      }
    }

    expect(violations).toEqual([]);
  });

  it.each(games.map((game) => [game.id, game] as const))(
    "enforces debug handle lifecycle, cursor restoration, and shared AudioContext safety for %s",
    async (_gameId: string, game: GameModule) => {
      const mockInput = createMockInput();
      const debug = new DebugRegistry();
      const returnToLauncher = vi.fn();
      const sharedAudio = createSharedAudioContextSpy();

      if (isCustomGameModule(game)) {
        const children: unknown[] = [];
        const container = {
          clientWidth: 1280,
          clientHeight: 720,
          style: { cursor: "default" },
          ownerDocument: {
            createElement: () => ({
              dataset: {},
              style: { width: "", height: "", display: "", touchAction: "", outline: "" },
              width: 0,
              height: 0,
              tabIndex: 0,
              getContext: () => null,
              remove: () => {},
            }),
          },
          appendChild: (node: unknown) => {
            children.push(node);
            return node;
          },
        } as unknown as HTMLElement;

        const handle = await game.mount(container, {
          input: mockInput,
          pollInput: () => mockInput.getSnapshot(),
          returnToLauncher,
          debug,
          getAudioContext: () => sharedAudio.context,
        });
        expect(debug.getActive()?.gameId).toBe(game.id);
        expect(debug.getState()).not.toBeNull();

        handle.dispose();
        expect(debug.getActive()).toBeNull();
        expect(container.style.cursor).toBe("default");
        expect(sharedAudio.close).not.toHaveBeenCalled();
        return;
      }

      const scene = await game.createScene({
        input: mockInput,
        returnToLauncher,
        debug,
        getAudioContext: () => sharedAudio.context,
      });
      expect(scene).toBeInstanceOf(Scene);

      const canvasStyle = { cursor: "default" };
      const fakeEngine = {
        drawWidth: 1280,
        drawHeight: 720,
        canvas: { style: canvasStyle },
        input: { pointers: { primary: { lastWorldPos: null } } },
        stats: { currFrame: { actors: { killed: 0 } } },
      } as unknown as Engine;

      Object.defineProperty(scene, "engine", {
        configurable: true,
        value: fakeEngine,
      });

      scene.onInitialize(fakeEngine);
      scene.onActivate({ engine: fakeEngine } as SceneActivationContext<unknown>);

      // Every game must register its own GameDebugHandle matching its registry id
      expect(debug.getActive()?.gameId).toBe(game.id);
      expect(debug.getState()).not.toBeNull();

      // Every game must unregister its debug handle, restore default cursor, and never close shared AudioContext
      scene.onDeactivate({ engine: fakeEngine } as SceneActivationContext);
      expect(debug.getActive()).toBeNull();
      expect(canvasStyle.cursor).toBe("default");
      expect(sharedAudio.close).not.toHaveBeenCalled();
    },
  );
});
