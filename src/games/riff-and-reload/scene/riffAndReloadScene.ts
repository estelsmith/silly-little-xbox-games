import { Actor, Color, Rectangle, Scene, vec, type Engine, type System } from "excalibur";
import type { GameDebugHandle } from "../../../shared/debug.ts";
import type { GameContext } from "../../../shared/types.ts";
import { MetalAudioEngine } from "../audio/metalAudio.ts";
import { EnemyComponent } from "../components/enemyComponent.ts";
import { HealthComponent } from "../components/healthComponent.ts";
import { ProjectileComponent } from "../components/projectileComponent.ts";
import { SpawnTelegraphComponent } from "../components/spawnTelegraphComponent.ts";
import { WeaponComponent } from "../components/weaponComponent.ts";
import {
  ARENA_HEIGHT,
  ARENA_MARGIN,
  ARENA_WIDTH,
  MAX_GRENADES,
  PLAYER_MAX_HP,
  type EnemyArchetype,
} from "../config.ts";
import { createAimOverlayEntity } from "../entities/aimOverlayEntity.ts";
import { createEnemyEntity } from "../entities/enemyEntity.ts";
import { createPlayerEntity } from "../entities/playerEntity.ts";
import { MatchState } from "../state/matchState.ts";
import { CombatSystem } from "../systems/combatSystem.ts";
import { EnemyAiSystem } from "../systems/enemyAiSystem.ts";
import { GrenadeSystem } from "../systems/grenadeSystem.ts";
import { LifetimeSystem } from "../systems/lifetimeSystem.ts";
import { PickupSystem } from "../systems/pickupSystem.ts";
import { PlayerControlSystem } from "../systems/playerControlSystem.ts";
import { SpawnWaveSystem } from "../systems/spawnWaveSystem.ts";
import { ArenaHud } from "./hud.ts";
import { freezeActors, unfreezeActors, type SavedMotion } from "./pauseFreeze.ts";

export class RiffAndReloadScene extends Scene {
  private readonly state = new MatchState();
  private readonly audio = new MetalAudioEngine();
  private hud: ArenaHud | null = null;
  private player: Actor | null = null;
  private spawnSystem: SpawnWaveSystem | null = null;
  private ecsSystems: System[] = [];
  private frozenMotion = new Map<Actor, SavedMotion>();
  private wasFrozenForGameOver = false;
  private initialized = false;

  constructor(private readonly context: GameContext) {
    super();
  }

  override onInitialize(_engine: Engine): void {
    if (this.initialized) {
      return;
    }
    this.initialized = true;

    // Register composable ECS systems
    this.spawnSystem = new SpawnWaveSystem(this.world, this, this.state);
    this.ecsSystems = [
      new PlayerControlSystem(this.world, this, this.context.input, this.state, this.audio),
      this.spawnSystem,
      new EnemyAiSystem(this.world, this, this.state),
      new GrenadeSystem(this.world, this, this.state, this.audio),
      new CombatSystem(this.world, this, this.state, this.audio),
      new PickupSystem(this.world, this.state, this.audio),
      new LifetimeSystem(this.world, this.state),
    ];
    for (const system of this.ecsSystems) {
      this.world.add(system);
    }
  }

  override onActivate(): void {
    this.resetMatch();
    this.audio.start();
    this.context.debug?.register(this.createDebugHandle());
  }

  private setCanvasCursor(cursor: "none" | "default"): void {
    const engine = this.engine as Engine | undefined;
    if (engine) {
      engine.canvas.style.cursor = cursor;
    }
  }

  override onDeactivate(): void {
    this.context.debug?.unregister("riff-and-reload");
    this.setCanvasCursor("default");
    this.audio.dispose();
    this.frozenMotion.clear();
    this.clear();
    this.player = null;
    this.hud = null;
    this.camera.clearAllStrategies();
    this.camera.pos = vec(ARENA_WIDTH / 2, ARENA_HEIGHT / 2);
  }

  private setSimFrozen(frozen: boolean): void {
    if (this.state.isSimFrozen === frozen) {
      return;
    }
    this.state.isSimFrozen = frozen;
    if (frozen) {
      if (!this.state.isPaused && !this.state.isGameOver) {
        this.frozenMotion = freezeActors(this.actors);
        this.audio.stop();
      }
    } else if (!this.state.isPaused && !this.state.isGameOver) {
      unfreezeActors(this.frozenMotion);
      this.audio.start();
    }
  }

  private stepSimulationFrame(dtMs = 16): void {
    if (this.state.isPaused || this.state.isGameOver) {
      return;
    }
    const wasFrozen = this.state.isSimFrozen;
    if (wasFrozen) {
      unfreezeActors(this.frozenMotion);
      this.state.isSimFrozen = false;
    }
    for (const system of this.ecsSystems) {
      system.onUpdate(dtMs);
    }
    if (wasFrozen) {
      this.state.isSimFrozen = true;
      this.frozenMotion = freezeActors(this.actors);
    }
  }

  private clearEnemiesAndBullets(): void {
    for (const actor of this.actors) {
      if (
        actor.has(EnemyComponent) ||
        actor.has(SpawnTelegraphComponent) ||
        actor.has(ProjectileComponent)
      ) {
        actor.kill();
      }
    }
  }

  private spawnDebugEnemy(archetype: EnemyArchetype, x?: number, y?: number): Actor {
    const spawnX =
      typeof x === "number"
        ? Math.max(ARENA_MARGIN + 24, Math.min(ARENA_WIDTH - ARENA_MARGIN - 24, x))
        : ARENA_WIDTH / 2 + 200;
    const spawnY =
      typeof y === "number"
        ? Math.max(ARENA_MARGIN + 24, Math.min(ARENA_HEIGHT - ARENA_MARGIN - 24, y))
        : ARENA_HEIGHT / 2 - 120;
    const enemy = createEnemyEntity(archetype, spawnX, spawnY);
    if (this.player) {
      enemy.rotation = Math.atan2(this.player.pos.y - spawnY, this.player.pos.x - spawnX);
    }
    this.add(enemy);
    return enemy;
  }

  private createDebugHandle(): GameDebugHandle {
    return {
      gameId: "riff-and-reload",
      title: "Riff & Reload",
      getState: () => {
        const health = this.player?.get(HealthComponent);
        const weapon = this.player?.get(WeaponComponent);
        const enemyCount = this.actors.filter((a) => !a.isKilled && a.has(EnemyComponent)).length;
        return {
          wave: this.state.wave,
          score: this.state.score,
          hp: health?.hp ?? 0,
          grenades: weapon?.grenades ?? 0,
          recoil: weapon ? Number(weapon.recoil.toFixed(2)) : 0,
          enemyCount,
          isPaused: this.state.isPaused,
          isGameOver: this.state.isGameOver,
          isSimFrozen: this.state.isSimFrozen,
          isGodMode: this.state.isGodMode,
        };
      },
      controls: [
        {
          kind: "toggle",
          id: "freezeSim",
          label: "Freeze Simulation (no Pause UI)",
          get: () => this.state.isSimFrozen,
          set: (value) => {
            this.setSimFrozen(value);
          },
        },
        {
          kind: "action",
          id: "stepFrame",
          label: "Step 1 Frame (16ms)",
          run: () => {
            this.stepSimulationFrame(16);
          },
        },
        {
          kind: "toggle",
          id: "godMode",
          label: "God Mode (Invincible)",
          get: () => this.state.isGodMode,
          set: (value) => {
            this.state.isGodMode = value;
          },
        },
        {
          kind: "number",
          id: "hp",
          label: "Player HP",
          min: 0,
          max: PLAYER_MAX_HP,
          step: 5,
          presets: [100, 50, 15, 1],
          get: () => this.player?.get(HealthComponent).hp ?? 0,
          set: (value) => {
            const health = this.player?.get(HealthComponent);
            if (health) {
              health.hp = value;
              if (value <= 0) {
                this.state.isGameOver = true;
              }
            }
          },
        },
        {
          kind: "number",
          id: "grenades",
          label: "Grenades",
          min: 0,
          max: MAX_GRENADES,
          step: 1,
          presets: [0, 1, 2, 3],
          get: () => this.player?.get(WeaponComponent).grenades ?? 0,
          set: (value) => {
            const weapon = this.player?.get(WeaponComponent);
            if (weapon) {
              weapon.grenades = Math.round(value);
            }
          },
        },
        {
          kind: "number",
          id: "recoil",
          label: "Recoil Bloom",
          min: 0,
          max: 1,
          step: 0.1,
          presets: [0, 0.5, 1],
          get: () => Number((this.player?.get(WeaponComponent).recoil ?? 0).toFixed(2)),
          set: (value) => {
            const weapon = this.player?.get(WeaponComponent);
            if (weapon) {
              weapon.recoil = value;
            }
          },
        },
        {
          kind: "number",
          id: "wave",
          label: "Jump to Wave",
          min: 1,
          max: 99,
          step: 1,
          presets: [1, 2, 3, 4, 5, 10],
          get: () => Math.max(1, this.state.wave),
          set: (value) => {
            this.spawnSystem?.jumpToWave(value);
          },
        },
        {
          kind: "action",
          id: "spawnRusher",
          label: "Spawn Rusher",
          run: () => {
            this.spawnDebugEnemy("rusher");
          },
        },
        {
          kind: "action",
          id: "spawnShooter",
          label: "Spawn Shooter",
          run: () => {
            this.spawnDebugEnemy("shooter");
          },
        },
        {
          kind: "action",
          id: "spawnSpreader",
          label: "Spawn Spreader",
          run: () => {
            this.spawnDebugEnemy("spreader");
          },
        },
        {
          kind: "action",
          id: "spawnBrute",
          label: "Spawn Brute",
          run: () => {
            this.spawnDebugEnemy("brute");
          },
        },
        {
          kind: "action",
          id: "clearEnemies",
          label: "Clear Enemies & Bullets",
          run: () => {
            this.clearEnemiesAndBullets();
          },
        },
        {
          kind: "action",
          id: "togglePause",
          label: "Toggle Pause Screen",
          run: () => {
            if (!this.state.isGameOver) {
              this.setPaused(!this.state.isPaused);
            }
          },
        },
        {
          kind: "action",
          id: "triggerGameOver",
          label: "Trigger Game Over",
          run: () => {
            const health = this.player?.get(HealthComponent);
            if (health) {
              health.hp = 0;
            }
            this.state.isPaused = false;
            this.state.isGameOver = true;
          },
        },
        {
          kind: "action",
          id: "resetMatch",
          label: "Reset Match",
          run: () => {
            this.resetMatch();
            this.audio.start();
          },
        },
      ],
      actions: {
        spawnEnemy: (archetype: unknown, x?: unknown, y?: unknown) => {
          const valid: readonly EnemyArchetype[] = ["rusher", "shooter", "spreader", "brute"];
          const kind = valid.includes(archetype as EnemyArchetype)
            ? (archetype as EnemyArchetype)
            : "rusher";
          this.spawnDebugEnemy(
            kind,
            typeof x === "number" ? x : undefined,
            typeof y === "number" ? y : undefined,
          );
        },
        setPlayerPos: (x: unknown, y: unknown) => {
          if (this.player && typeof x === "number" && typeof y === "number") {
            this.player.pos = vec(x, y);
          }
        },
        setAimTarget: (x: unknown, y: unknown) => {
          if (this.player && typeof x === "number" && typeof y === "number") {
            const weapon = this.player.get(WeaponComponent);
            weapon.aimTargetX = x;
            weapon.aimTargetY = y;
            weapon.aimAngle = Math.atan2(y - this.player.pos.y, x - this.player.pos.x);
            this.player.rotation = weapon.aimAngle;
          }
        },
      },
    };
  }

  private setPaused(paused: boolean): void {
    if (this.state.isPaused === paused) {
      return;
    }
    this.state.isPaused = paused;
    if (paused) {
      this.setCanvasCursor("default");
      if (!this.state.isSimFrozen) {
        this.frozenMotion = freezeActors(this.actors);
        this.audio.stop();
      }
    } else {
      this.setCanvasCursor("none");
      this.state.inputConsumedThisFrame = true;
      if (!this.state.isSimFrozen) {
        unfreezeActors(this.frozenMotion);
        this.audio.start();
      }
    }
  }

  private resetMatch(): void {
    this.clear();
    this.frozenMotion.clear();
    this.wasFrozenForGameOver = false;
    this.state.reset();
    this.state.inputConsumedThisFrame = true;
    this.spawnSystem?.reset();
    this.camera.clearAllStrategies();
    this.camera.pos = vec(ARENA_WIDTH / 2, ARENA_HEIGHT / 2);
    this.setCanvasCursor("none");

    // Arena floor & border
    const floor = new Actor({
      pos: vec(ARENA_WIDTH / 2, ARENA_HEIGHT / 2),
      width: ARENA_WIDTH,
      height: ARENA_HEIGHT,
      color: Color.fromHex("#0e0c14"),
      z: 0,
    });
    this.add(floor);

    const border = new Actor({
      pos: vec(ARENA_WIDTH / 2, ARENA_HEIGHT / 2),
      z: 1,
    });
    border.graphics.use(
      new Rectangle({
        width: ARENA_WIDTH - ARENA_MARGIN * 2,
        height: ARENA_HEIGHT - ARENA_MARGIN * 2,
        color: Color.Transparent,
        strokeColor: Color.fromHex("#3b1d2a"),
        lineWidth: 4,
      }),
    );
    this.add(border);

    this.player = createPlayerEntity();
    // Brief grace cooldown so clicking the launcher card doesn't fire a stray shot on frame 1
    this.player.get(WeaponComponent).fireCooldownSec = 0.2;
    this.add(this.player);
    this.add(createAimOverlayEntity(this.player, this.state));

    this.hud = new ArenaHud(this, {
      onPrimaryAction: () => {
        if (this.state.isGameOver) {
          this.resetMatch();
          this.audio.start();
        } else if (this.state.isPaused) {
          this.setPaused(false);
        }
      },
      onReturnToLauncher: () => {
        this.context.returnToLauncher();
      },
    });
  }

  override onPreUpdate(): void {
    const snapshot = this.context.input.getSnapshot();

    if (this.state.isGameOver) {
      if (!this.wasFrozenForGameOver) {
        this.wasFrozenForGameOver = true;
        this.setCanvasCursor("default");
        this.frozenMotion = freezeActors(this.actors);
        this.audio.stop();
      }
      if (snapshot.justPressed.confirm) {
        this.resetMatch();
        this.audio.start();
      } else if (snapshot.justPressed.cancel || snapshot.justPressed.pause) {
        this.context.returnToLauncher();
      }
    } else if (this.state.isPaused) {
      if (snapshot.justPressed.pause || snapshot.justPressed.confirm) {
        this.setPaused(false);
      } else if (snapshot.justPressed.cancel) {
        this.context.returnToLauncher();
      }
    } else if (snapshot.justPressed.pause) {
      this.setPaused(true);
    }

    if (this.player && this.hud) {
      const health = this.player.get(HealthComponent);
      const weapon = this.player.get(WeaponComponent);
      this.hud.sync(health.hp, weapon.grenades, this.state);
    }
  }
}
