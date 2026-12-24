import { defineConfig, loadEnv, type Plugin } from "vite";

const BABYLON_WGSL_PATH_RE = /[/\\]@babylonjs[/\\]core[/\\]ShadersWGSL[/\\]/;
const BABYLON_CORE_OR_LOADERS_RE = /node_modules[/\\]@babylonjs[/\\](?:core|loaders)[/\\]/;
const BABYLON_DYNAMIC_ONLY_RE = /[/\\](?:ShadersWGSL|Shaders|openpbr|TextureLoaders)[/\\]/i;

function stripBabylonWebGpuShaders(): Plugin {
  return {
    name: "strip-babylon-webgpu-shaders",
    apply: "build",
    load(id: string) {
      if (BABYLON_WGSL_PATH_RE.test(id)) {
        return "export {};";
      }
      return null;
    },
  };
}

interface ChildProcessModule {
  readonly execSync?: (
    command: string,
    options: { readonly encoding: "utf8"; readonly stdio: readonly ["ignore", "pipe", "ignore"] },
  ) => string;
}

interface NodeProcessLike {
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly stdout?: { readonly isTTY?: boolean };
  readonly getBuiltinModule?: (id: string) => unknown;
}

const AGENT_ENV_VARS: readonly string[] = [
  "ANTIGRAVITY_AGENT",
  "CLAUDECODE",
  "CODEX_CI",
  "CURSOR_AGENT",
  "GEMINI_CLI",
];

function shouldAutoOpenBrowser(
  env: Readonly<Record<string, string | undefined>>,
  isTTY: boolean,
): boolean {
  const explicit = env["VITE_OPEN"]?.trim().toLowerCase();
  if (explicit === "true" || explicit === "1") {
    return true;
  }
  if (explicit === "false" || explicit === "0" || env["NO_OPEN"] || env["CI"]) {
    return false;
  }
  if (AGENT_ENV_VARS.some((key) => Boolean(env[key]))) {
    return false;
  }
  if (!isTTY || env["TERM"] === "dumb") {
    return false;
  }
  return true;
}

function getNodeProcess(): NodeProcessLike | undefined {
  return (globalThis as { readonly process?: NodeProcessLike }).process;
}

function resolveBuildHash(env: Readonly<Record<string, string | undefined>>): string {
  const override = env["VITE_BUILD_HASH"]?.trim();
  if (override) {
    return override;
  }
  const ciSha = env["GITHUB_SHA"]?.trim();
  if (ciSha && ciSha.length >= 7) {
    return ciSha.slice(0, 7);
  }
  try {
    const cp = getNodeProcess()?.getBuiltinModule?.("node:child_process") as
      ChildProcessModule | undefined;
    const hash = cp
      ?.execSync?.("git rev-parse --short HEAD", {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      })
      .trim();
    if (hash) {
      return hash;
    }
  } catch {
    // Fallback when git metadata is unavailable
  }
  return "dev";
}

function resolveBuildTime(env: Readonly<Record<string, string | undefined>>): {
  readonly isoUtc: string;
  readonly useUtc: boolean;
} {
  const override = env["VITE_BUILD_TIME"]?.trim();
  if (override) {
    return { isoUtc: override, useUtc: true };
  }
  return { isoUtc: new Date().toISOString(), useUtc: false };
}

export default defineConfig(({ mode }) => {
  const nodeProcess = getNodeProcess();
  const env: Readonly<Record<string, string | undefined>> = {
    ...loadEnv(mode, ".", ""),
    ...nodeProcess?.env,
  };
  const buildHash = resolveBuildHash(env);
  const buildTime = resolveBuildTime(env);
  const autoOpen = shouldAutoOpenBrowser(env, Boolean(nodeProcess?.stdout?.isTTY));

  return {
    base: "./",
    assetsInclude: ["**/*.glb"],
    plugins: [stripBabylonWebGpuShaders()],
    define: {
      __BUILD_HASH__: JSON.stringify(buildHash),
      __BUILD_TIME_UTC__: JSON.stringify(buildTime.isoUtc),
      __BUILD_TIME_USE_UTC__: JSON.stringify(buildTime.useUtc),
    },
    server: {
      port: 5180,
      open: autoOpen,
    },
    preview: {
      port: 4180,
      open: false,
    },
    build: {
      outDir: "dist",
      assetsDir: "assets",
      sourcemap: false,
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              {
                name: "vendor-excalibur",
                test: /node_modules[\\/]excalibur/,
              },
              {
                name: "vendor-babylon",
                test: (id: string) =>
                  BABYLON_CORE_OR_LOADERS_RE.test(id) && !BABYLON_DYNAMIC_ONLY_RE.test(id),
              },
            ],
          },
        },
      },
    },
  };
});
