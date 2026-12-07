import type { Actor } from "excalibur";
import type { GameDebugHandle } from "../../../shared/debug.ts";
import { isLiveActor } from "../components/poolableComponent.ts";
import { VehicleComponent } from "../components/vehicleComponent.ts";
import {
  ALL_CIVILIAN_ARCHETYPES,
  ALL_ENEMY_ARCHETYPES,
  MAX_SPEED_MPH,
  MIN_SPEED_MPH,
  PLAYER_MAX_HP,
  SECTOR_DISTANCE_METERS,
  VAN_FIRST_SPAWN_METERS,
  VAN_INTERVAL_METERS,
  type ActiveGadgetKind,
  type CivilianArchetype,
  type EnemyArchetype,
  type GadgetKind,
} from "../config.ts";
import type { RoadHazardKind } from "../components/hazardComponent.ts";
import type { HighwayMatchState } from "../state/matchState.ts";

export interface HighwayDebugSceneBridge {
  readonly state: HighwayMatchState;
  getPlayer(): Actor | null;
  getActors(): readonly Actor[];
  setSimFrozen(frozen: boolean): void;
  setDebugPanelPaused(paused: boolean): void;
  stepSimulationFrame(dtMs?: number): void;
  spawnDebugEnemy(archetype: EnemyArchetype, x?: number, y?: number): Actor;
  spawnDebugCivilian(archetype: CivilianArchetype, x?: number, y?: number): Actor;
  spawnDebugWeaponsVan(gadget?: ActiveGadgetKind, x?: number, y?: number): Actor;
  spawnDebugHazard(kind: RoadHazardKind, x?: number, y?: number): Actor;
  fireDebugGuns(): void;
  deployDebugGadget(): boolean;
  clearTraffic(): void;
  setPaused(paused: boolean): void;
  triggerGameOver(): void;
  restartMatch(): void;
}

const VALID_GADGETS: readonly GadgetKind[] = ["none", "smoke_screen", "oil_slick", "roof_rockets"];
const VALID_HAZARDS: readonly RoadHazardKind[] = ["world_oil", "player_oil", "smoke_cloud"];

export function createHighwayDebugHandle(bridge: HighwayDebugSceneBridge): GameDebugHandle {
  return {
    gameId: "highway-interceptor",
    title: "Highway Interceptor",
    onPanelOpenChange: (open) => {
      bridge.setDebugPanelPaused(open);
    },
    getState: () => {
      const player = bridge.getPlayer();
      let enemyCount = 0;
      let civilianCount = 0;
      let vanLive = false;
      for (const actor of bridge.getActors()) {
        if (!isLiveActor(actor) || !actor.has(VehicleComponent)) continue;
        const kind = actor.get(VehicleComponent).kind;
        if (kind === "enemy") enemyCount += 1;
        else if (kind === "civilian") civilianCount += 1;
        else if (kind === "weapons_van") vanLive = true;
      }

      return {
        score: Math.floor(bridge.state.score),
        bestScore: Math.floor(bridge.state.bestScore),
        distanceMeters: Math.floor(bridge.state.distanceMeters),
        sector: bridge.state.sector,
        speedMph: Math.round(bridge.state.speedMph),
        hp: Math.round(bridge.state.playerHp),
        maxHp: Math.round(bridge.state.playerMaxHp),
        activeGadget: bridge.state.activeGadget,
        gadgetAmmo: bridge.state.gadgetAmmo,
        combo: bridge.state.combo,
        comboMultiplier: bridge.state.comboMultiplier,
        enemiesDestroyed: bridge.state.enemiesDestroyed,
        vansDocked: bridge.state.vansDocked,
        enemyCount,
        civilianCount,
        vanActive: vanLive,
        isDocking: bridge.state.isDocking,
        isPaused: bridge.state.isPaused,
        isGameOver: bridge.state.isGameOver,
        isSimFrozen: bridge.state.isSimFrozen,
        isDebugPanelPaused: bridge.state.isDebugPanelPaused,
        isGodMode: bridge.state.isGodMode,
        playerX: player ? Math.round(player.pos.x) : 0,
        playerY: player ? Math.round(player.pos.y) : 0,
      };
    },
    controls: [
      {
        kind: "toggle",
        id: "freezeSim",
        label: "Freeze Simulation (no Pause UI)",
        get: () => bridge.state.isSimFrozen,
        set: (value) => {
          bridge.setSimFrozen(value);
        },
      },
      {
        kind: "action",
        id: "stepFrame",
        label: "Step 1 Frame (16ms)",
        run: () => {
          bridge.stepSimulationFrame(16);
        },
      },
      {
        kind: "toggle",
        id: "godMode",
        label: "God Mode (Invincible)",
        get: () => bridge.state.isGodMode,
        set: (value) => {
          bridge.state.isGodMode = value;
        },
      },
      {
        kind: "number",
        id: "hp",
        label: "Hull HP",
        min: 0,
        max: PLAYER_MAX_HP,
        step: 5,
        presets: [100, 60, 20, 1],
        get: () => Math.round(bridge.state.playerHp),
        set: (value) => {
          const player = bridge.getPlayer();
          if (player) {
            const v = player.get(VehicleComponent);
            v.hp = Math.max(0, Math.min(v.maxHp, value));
            bridge.state.playerHp = v.hp;
            if (v.hp <= 0) {
              bridge.triggerGameOver();
            }
          }
        },
      },
      {
        kind: "number",
        id: "speedMph",
        label: "Speed (MPH)",
        min: MIN_SPEED_MPH,
        max: MAX_SPEED_MPH,
        step: 10,
        presets: [60, 102, 150, 195],
        get: () => Math.round(bridge.state.speedMph),
        set: (value) => {
          bridge.state.speedMph = Math.max(MIN_SPEED_MPH, Math.min(MAX_SPEED_MPH, value));
        },
      },
      {
        kind: "number",
        id: "sector",
        label: "Coastal Sector",
        min: 1,
        max: 4,
        step: 1,
        presets: [1, 2, 3, 4],
        get: () => bridge.state.sector,
        set: (value) => {
          const clamped = Math.max(1, Math.min(4, Math.round(value)));
          bridge.state.sector = clamped;
          bridge.state.distanceMeters = (clamped - 1) * SECTOR_DISTANCE_METERS;
          if (
            bridge.state.nextVanDistanceMeters >
            bridge.state.distanceMeters + VAN_INTERVAL_METERS
          ) {
            bridge.state.nextVanDistanceMeters =
              bridge.state.distanceMeters + VAN_FIRST_SPAWN_METERS;
          }
        },
      },
      {
        kind: "action",
        id: "equipSmoke",
        label: "Equip Smoke Screen",
        run: () => {
          bridge.state.equipGadget("smoke_screen");
        },
      },
      {
        kind: "action",
        id: "equipOil",
        label: "Equip Oil Slick",
        run: () => {
          bridge.state.equipGadget("oil_slick");
        },
      },
      {
        kind: "action",
        id: "equipRockets",
        label: "Equip Roof Rockets",
        run: () => {
          bridge.state.equipGadget("roof_rockets");
        },
      },
      {
        kind: "action",
        id: "spawnWeaponsVan",
        label: "Spawn Weapons Van",
        run: () => {
          bridge.spawnDebugWeaponsVan();
        },
      },
      {
        kind: "action",
        id: "spawnSwitcher",
        label: "Spawn Switcher",
        run: () => {
          bridge.spawnDebugEnemy("switcher");
        },
      },
      {
        kind: "action",
        id: "spawnEnforcer",
        label: "Spawn Enforcer",
        run: () => {
          bridge.spawnDebugEnemy("enforcer");
        },
      },
      {
        kind: "action",
        id: "spawnSlasher",
        label: "Spawn Tire Slasher",
        run: () => {
          bridge.spawnDebugEnemy("tire_slasher");
        },
      },
      {
        kind: "action",
        id: "spawnRoadLord",
        label: "Spawn Road Lord",
        run: () => {
          bridge.spawnDebugEnemy("road_lord");
        },
      },
      {
        kind: "action",
        id: "spawnCivilian",
        label: "Spawn Civilian",
        run: () => {
          bridge.spawnDebugCivilian("sedan_blue");
        },
      },
      {
        kind: "action",
        id: "clearTraffic",
        label: "Clear Traffic & Hazards",
        run: () => {
          bridge.clearTraffic();
        },
      },
      {
        kind: "action",
        id: "togglePause",
        label: "Toggle Pause Screen",
        run: () => {
          if (!bridge.state.isGameOver) {
            bridge.setPaused(!bridge.state.isPaused);
          }
        },
      },
      {
        kind: "action",
        id: "triggerGameOver",
        label: "Trigger Game Over",
        run: () => {
          bridge.triggerGameOver();
        },
      },
      {
        kind: "action",
        id: "resetMatch",
        label: "Reset Run",
        run: () => {
          bridge.restartMatch();
        },
      },
    ],
    actions: {
      setPlayerPos: (x: unknown, y: unknown) => {
        const player = bridge.getPlayer();
        if (player && typeof x === "number" && typeof y === "number") {
          player.pos.setTo(x, y);
        }
      },
      setSpeed: (mph: unknown) => {
        if (typeof mph === "number") {
          bridge.state.speedMph = Math.max(MIN_SPEED_MPH, Math.min(MAX_SPEED_MPH, mph));
        }
      },
      setRoadScroll: (scrollY: unknown) => {
        if (typeof scrollY === "number") {
          bridge.state.roadScrollY = scrollY;
        }
      },
      setGadget: (kind: unknown) => {
        if (VALID_GADGETS.includes(kind as GadgetKind)) {
          bridge.state.equipGadget(kind as GadgetKind);
        }
      },
      setCombo: (combo: unknown) => {
        if (typeof combo === "number") {
          const safe = Math.max(0, Math.round(combo));
          bridge.state.combo = safe;
          bridge.state.comboTimerSec = safe > 0 ? 5.0 : 0;
        }
      },
      setStatusBanner: (text: unknown, colorHex?: unknown) => {
        if (typeof text === "string") {
          bridge.state.showBanner(
            text,
            typeof colorHex === "string" ? colorHex : "#4ade80",
            text.length > 0 ? 3.0 : 0,
          );
        }
      },
      spawnEnemy: (archetype: unknown, x?: unknown, y?: unknown) => {
        const kind = ALL_ENEMY_ARCHETYPES.includes(archetype as EnemyArchetype)
          ? (archetype as EnemyArchetype)
          : "switcher";
        bridge.spawnDebugEnemy(
          kind,
          typeof x === "number" ? x : undefined,
          typeof y === "number" ? y : undefined,
        );
      },
      spawnCivilian: (archetype: unknown, x?: unknown, y?: unknown) => {
        const kind = ALL_CIVILIAN_ARCHETYPES.includes(archetype as CivilianArchetype)
          ? (archetype as CivilianArchetype)
          : "sedan_blue";
        bridge.spawnDebugCivilian(
          kind,
          typeof x === "number" ? x : undefined,
          typeof y === "number" ? y : undefined,
        );
      },
      spawnVan: (gadget?: unknown, x?: unknown, y?: unknown) => {
        const safeGadget: ActiveGadgetKind =
          gadget === "oil_slick" || gadget === "roof_rockets" || gadget === "smoke_screen"
            ? gadget
            : "roof_rockets";
        bridge.spawnDebugWeaponsVan(
          safeGadget,
          typeof x === "number" ? x : undefined,
          typeof y === "number" ? y : undefined,
        );
      },
      spawnHazard: (kind: unknown, x?: unknown, y?: unknown) => {
        const safeKind = VALID_HAZARDS.includes(kind as RoadHazardKind)
          ? (kind as RoadHazardKind)
          : "world_oil";
        bridge.spawnDebugHazard(
          safeKind,
          typeof x === "number" ? x : undefined,
          typeof y === "number" ? y : undefined,
        );
      },
      fireGuns: () => {
        bridge.fireDebugGuns();
      },
      deployGadget: () => {
        bridge.deployDebugGadget();
      },
    },
  };
}
