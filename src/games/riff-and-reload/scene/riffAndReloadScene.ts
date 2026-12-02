import { Actor, Color, Rectangle, Scene, vec, type Engine, type System } from "excalibur";
import type { GameContext } from "../../../shared/types.ts";
import { MetalAudioEngine } from "../audio/metalAudio.ts";
import { EnemyComponent } from "../components/enemyComponent.ts";
import { HealthComponent } from "../components/healthComponent.ts";
import { ProjectileComponent } from "../components/projectileComponent.ts";
import { SpawnTelegraphComponent } from "../components/spawnTelegraphComponent.ts";
import { WeaponComponent } from "../components/weaponComponent.ts";
import { ARENA_HEIGHT, ARENA_MARGIN, ARENA_WIDTH, type EnemyArchetype } from "../config.ts";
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
import { createRiffDebugHandle } from "./debugHandle.ts";
import { ArenaHud } from "./hud.ts";
import { freezeActors, unfreezeActors, type SavedMotion } from "./pauseFreeze.ts";

export class RiffAndReloadScene extends Scene {
  private readonly state = new MatchState();
  private readonly audio = new MetalAudioEngine();
  private hud: ArenaHud | null = null;
  private player: Actor | null = null;
  private playerControlSystem: PlayerControlSystem | null = null;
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
    this.playerControlSystem = new PlayerControlSystem(
      this.world,
      this,
      this.context.input,
      this.state,
      this.audio,
    );
    this.spawnSystem = new SpawnWaveSystem(this.world, this, this.state);
    this.ecsSystems = [
      this.playerControlSystem,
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
    this.context.debug?.register(
      createRiffDebugHandle({
        state: this.state,
        getPlayer: () => this.player,
        getActors: () => this.actors,
        setSimFrozen: (frozen) => {
          this.setSimFrozen(frozen);
        },
        stepSimulationFrame: (dtMs) => {
          this.stepSimulationFrame(dtMs);
        },
        jumpToWave: (wave) => {
          this.spawnSystem?.jumpToWave(wave);
        },
        spawnDebugEnemy: (archetype, x, y) => this.spawnDebugEnemy(archetype, x, y),
        clearEnemiesAndBullets: () => {
          this.clearEnemiesAndBullets();
        },
        setPaused: (paused) => {
          this.setPaused(paused);
        },
        triggerGameOver: () => {
          this.triggerGameOver();
        },
        restartMatch: () => {
          this.resetMatch();
          this.audio.start();
        },
      }),
    );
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
    this.playerControlSystem?.reset();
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

  private triggerGameOver(): void {
    const health = this.player?.get(HealthComponent);
    if (health) {
      health.hp = 0;
    }
    this.state.isPaused = false;
    this.state.isGameOver = true;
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
    this.playerControlSystem?.reset();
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
        if (!this.state.isSimFrozen && !this.state.isPaused) {
          this.frozenMotion = freezeActors(this.actors);
        }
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
