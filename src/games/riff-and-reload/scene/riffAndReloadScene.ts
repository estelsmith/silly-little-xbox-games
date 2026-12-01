import { Actor, Color, Rectangle, Scene, vec, type Engine } from "excalibur";
import type { GameContext } from "../../../shared/types.ts";
import { MetalAudioEngine } from "../audio/metalAudio.ts";
import { HealthComponent } from "../components/healthComponent.ts";
import { WeaponComponent } from "../components/weaponComponent.ts";
import { ARENA_HEIGHT, ARENA_MARGIN, ARENA_WIDTH } from "../config.ts";
import { createAimOverlayEntity } from "../entities/aimOverlayEntity.ts";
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
    this.world.add(new PlayerControlSystem(this.world, this, this.context.input, this.state, this.audio));
    this.world.add(this.spawnSystem);
    this.world.add(new EnemyAiSystem(this.world, this, this.state));
    this.world.add(new GrenadeSystem(this.world, this, this.state, this.audio));
    this.world.add(new CombatSystem(this.world, this, this.state, this.audio));
    this.world.add(new PickupSystem(this.world, this.state, this.audio));
    this.world.add(new LifetimeSystem(this.world, this.state));
  }

  override onActivate(): void {
    this.resetMatch();
    this.audio.start();
  }

  private setCanvasCursor(cursor: "none" | "default"): void {
    const engine = this.engine as Engine | undefined;
    if (engine) {
      engine.canvas.style.cursor = cursor;
    }
  }

  override onDeactivate(): void {
    this.setCanvasCursor("default");
    this.audio.dispose();
    this.frozenMotion.clear();
    this.clear();
    this.player = null;
    this.hud = null;
    this.camera.clearAllStrategies();
    this.camera.pos = vec(ARENA_WIDTH / 2, ARENA_HEIGHT / 2);
  }

  private setPaused(paused: boolean): void {
    if (this.state.isPaused === paused) {
      return;
    }
    this.state.isPaused = paused;
    if (paused) {
      this.setCanvasCursor("default");
      this.frozenMotion = freezeActors(this.actors);
      this.audio.stop();
    } else {
      this.setCanvasCursor("none");
      this.state.inputConsumedThisFrame = true;
      unfreezeActors(this.frozenMotion);
      this.audio.start();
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
