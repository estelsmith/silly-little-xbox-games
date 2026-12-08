import { FreeCamera } from "@babylonjs/core/Cameras/freeCamera";
import type { AbstractEngine } from "@babylonjs/core/Engines/abstractEngine";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import { mountBabylonGame } from "./babylonHost.ts";
import type { CustomGameContext, CustomGameModule, GameRuntimeHandle } from "./types.ts";

export const BABYLON_SMOKE_GAME_ID = "__babylon-smoke__";

const MOVE_SPEED = 4.5;
const ROTATION_SPEED = 1.1;
const ARENA_HALF_EXTENT = 4.5;
const FIXED_STEP_SECONDS = 1 / 60;

export interface BabylonSmokeOptions {
  readonly engineFactory?: (canvas: HTMLCanvasElement) => AbstractEngine;
}

function mountBabylonSmokeScene(
  container: HTMLElement,
  context: CustomGameContext,
  options: BabylonSmokeOptions = {},
): GameRuntimeHandle {
  return mountBabylonGame(container, context, {
    gameId: BABYLON_SMOKE_GAME_ID,
    clearColor: new Color4(12 / 255, 18 / 255, 24 / 255, 1),
    engineFactory: options.engineFactory,
    setup({ scene }) {
      const camera = new FreeCamera("smokeCamera", new Vector3(0, 4.2, -9.5), scene);
      camera.setTarget(new Vector3(0, 0.9, 0));

      const hemiLight = new HemisphericLight("smokeHemi", new Vector3(0, 1, 0), scene);
      hemiLight.intensity = 0.65;
      hemiLight.groundColor = new Color3(0.08, 0.14, 0.1);

      const dirLight = new DirectionalLight("smokeDir", new Vector3(-0.6, -1, 0.5), scene);
      dirLight.intensity = 0.95;

      const floorMat = new StandardMaterial("smokeFloorMat", scene);
      floorMat.diffuseColor = new Color3(0.11, 0.15, 0.2);
      floorMat.specularColor = new Color3(0.08, 0.12, 0.14);

      const floor = CreateGround("smokeFloor", { width: 12, height: 12, subdivisions: 2 }, scene);
      floor.material = floorMat;

      const monolithMat = new StandardMaterial("smokeMonolithMat", scene);
      monolithMat.diffuseColor = new Color3(0.16, 0.78, 0.32);
      monolithMat.emissiveColor = new Color3(0.04, 0.22, 0.08);
      monolithMat.specularColor = new Color3(0.45, 0.95, 0.55);

      const monolith = CreateBox("smokeMonolith", { size: 1.8 }, scene);
      monolith.position.set(0, 1.1, 0);
      monolith.material = monolithMat;

      let frozen = false;
      let frameCount = 0;

      const stepSimulation = (dtSeconds: number): void => {
        const snap = context.input.getSnapshot();
        if (snap.justPressed.pause || snap.justPressed.cancel) {
          context.returnToLauncher();
          return;
        }

        const nextX = Math.max(
          -ARENA_HALF_EXTENT,
          Math.min(ARENA_HALF_EXTENT, monolith.position.x + snap.moveX * MOVE_SPEED * dtSeconds),
        );
        const nextZ = Math.max(
          -ARENA_HALF_EXTENT,
          Math.min(ARENA_HALF_EXTENT, monolith.position.z - snap.moveY * MOVE_SPEED * dtSeconds),
        );
        monolith.position.x = nextX;
        monolith.position.z = nextZ;
        monolith.rotation.y += ROTATION_SPEED * dtSeconds;
        monolith.rotation.x = 0.22;
        frameCount += 1;
      };

      const resetPose = (): void => {
        monolith.position.set(0, 1.1, 0);
        monolith.rotation.set(0.22, 0.55, 0);
        frameCount = 0;
      };

      context.debug?.register({
        gameId: BABYLON_SMOKE_GAME_ID,
        title: "Babylon 3D Smoke Test",
        controls: [
          {
            kind: "toggle",
            id: "freezeSim",
            label: "Freeze Simulation",
            get: () => frozen,
            set: (value) => {
              frozen = value;
            },
          },
          {
            kind: "action",
            id: "stepFrame",
            label: "Step Frame",
            run: () => {
              stepSimulation(FIXED_STEP_SECONDS);
            },
          },
          {
            kind: "action",
            id: "resetPose",
            label: "Reset Pose",
            run: resetPose,
          },
        ],
        actions: {
          setPose: (x: unknown, z: unknown, rotY: unknown) => {
            if (typeof x === "number") monolith.position.x = x;
            if (typeof z === "number") monolith.position.z = z;
            if (typeof rotY === "number") monolith.rotation.y = rotY;
            monolith.rotation.x = 0.22;
          },
        },
        getState: () => ({
          runtime: "babylon",
          frozen,
          frameCount,
          cubeX: Number(monolith.position.x.toFixed(3)),
          cubeZ: Number(monolith.position.z.toFixed(3)),
          rotationY: Number(monolith.rotation.y.toFixed(3)),
          meshCount: scene.meshes.length,
        }),
      });

      return {
        onUpdate(dtSeconds: number): void {
          if (frozen) {
            const snap = context.input.getSnapshot();
            if (snap.justPressed.pause || snap.justPressed.cancel) {
              context.returnToLauncher();
            }
            return;
          }
          stepSimulation(dtSeconds);
        },
      };
    },
  });
}

export function createBabylonSmokeModule(options: BabylonSmokeOptions = {}): CustomGameModule {
  return {
    id: BABYLON_SMOKE_GAME_ID,
    title: "Babylon 3D Smoke Test",
    description: "Internal Babylon.js 3D runtime verification scene.",
    previewImage: "",
    runtime: "babylon",
    mount(container: HTMLElement, context: CustomGameContext): GameRuntimeHandle {
      return mountBabylonSmokeScene(container, context, options);
    },
  };
}
