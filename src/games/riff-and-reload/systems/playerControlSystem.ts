import {
  Actor,
  System,
  SystemType,
  TransformComponent,
  vec,
  type Engine,
  type Query,
  type Scene,
  type World,
} from "excalibur";
import type { InputReader } from "../../../shared/input.ts";
import type { MetalAudioEngine } from "../audio/metalAudio.ts";
import { HealthComponent } from "../components/healthComponent.ts";
import { WeaponComponent } from "../components/weaponComponent.ts";
import {
  ARENA_HEIGHT,
  ARENA_MARGIN,
  ARENA_WIDTH,
  GAMEPAD_RETICLE_DISTANCE,
  PISTOL_BULLET_SPEED,
  PISTOL_DAMAGE,
  PISTOL_SHAKE_DURATION_MS,
  PISTOL_SHAKE_INTENSITY,
  PLAYER_RADIUS,
  PLAYER_SPEED,
} from "../config.ts";
import { createBulletEntity } from "../entities/bulletEntity.ts";
import { createGrenadeEntity } from "../entities/grenadeEntity.ts";
import { createShellCasingEntity } from "../entities/shellCasingEntity.ts";
import type { MatchState } from "../state/matchState.ts";

export class PlayerControlSystem extends System {
  override readonly systemType = SystemType.Update;
  private readonly query: Query<
    typeof WeaponComponent | typeof HealthComponent | typeof TransformComponent
  >;
  private lastPointerX: number | null = null;
  private lastPointerY: number | null = null;
  private hasPointerMoved = false;
  private aimMode: "mouse" | "gamepad" = "mouse";

  constructor(
    world: World,
    private readonly scene: Scene,
    private readonly input: InputReader,
    private readonly state: MatchState,
    private readonly audio: MetalAudioEngine,
  ) {
    super();
    this.query = world.query([WeaponComponent, HealthComponent, TransformComponent]);
  }

  reset(): void {
    this.lastPointerX = null;
    this.lastPointerY = null;
    this.hasPointerMoved = false;
    this.aimMode = "mouse";
  }

  override onUpdate(elapsedMs: number): void {
    if (this.state.isSimulationHalted) {
      return;
    }

    const suppressCombatActions = this.state.inputConsumedThisFrame;
    this.state.inputConsumedThisFrame = false;

    const dtSec = elapsedMs / 1000;
    const snapshot = this.input.getSnapshot();

    for (const entity of this.query.entities) {
      if (!(entity instanceof Actor)) {
        continue;
      }
      const player = entity;
      const weapon = entity.get(WeaponComponent);
      const health = entity.get(HealthComponent);
      if (health.isDead) {
        continue;
      }

      health.tickTimers(dtSec);
      weapon.tick(dtSec);

      // Blink slightly while invulnerable
      player.graphics.opacity =
        health.invulnerableTimerSec > 0
          ? Math.floor(health.invulnerableTimerSec * 20) % 2 === 0
            ? 0.45
            : 1
          : 1;

      // Movement (Left stick or WASD)
      let vx = snapshot.moveX;
      let vy = snapshot.moveY;
      const mag = Math.hypot(vx, vy);
      if (mag > 1) {
        vx /= mag;
        vy /= mag;
      }
      player.vel = vec(vx * PLAYER_SPEED, vy * PLAYER_SPEED);

      // Clamp to arena bounds
      const minX = ARENA_MARGIN + PLAYER_RADIUS;
      const maxX = ARENA_WIDTH - ARENA_MARGIN - PLAYER_RADIUS;
      const minY = ARENA_MARGIN + PLAYER_RADIUS;
      const maxY = ARENA_HEIGHT - ARENA_MARGIN - PLAYER_RADIUS;
      player.pos.x = Math.max(minX, Math.min(maxX, player.pos.x));
      player.pos.y = Math.max(minY, Math.min(maxY, player.pos.y));

      // Aiming: Right Stick takes priority when pushed; preserve last gamepad aim when released
      // until the mouse pointer actually moves.
      const engine = this.scene.engine as Engine | undefined;
      const pointerPos = engine ? engine.input.pointers.primary.lastWorldPos : null;
      const pointerChanged =
        pointerPos !== null &&
        this.lastPointerX !== null &&
        this.lastPointerY !== null &&
        Math.hypot(pointerPos.x - this.lastPointerX, pointerPos.y - this.lastPointerY) > 1;

      if (pointerPos !== null) {
        if (pointerChanged) {
          this.hasPointerMoved = true;
          this.aimMode = "mouse";
        }
        this.lastPointerX = pointerPos.x;
        this.lastPointerY = pointerPos.y;
      }

      if (Math.hypot(snapshot.aimX, snapshot.aimY) > 0.15) {
        this.aimMode = "gamepad";
        weapon.aimAngle = Math.atan2(snapshot.aimY, snapshot.aimX);
      } else if (
        pointerPos !== null &&
        this.aimMode === "mouse" &&
        (!snapshot.gamepadConnected || this.hasPointerMoved)
      ) {
        const dx = pointerPos.x - player.pos.x;
        const dy = pointerPos.y - player.pos.y;
        if (Math.hypot(dx, dy) > 4) {
          weapon.aimAngle = Math.atan2(dy, dx);
        }
      }

      if (
        pointerPos !== null &&
        this.aimMode === "mouse" &&
        (!snapshot.gamepadConnected || this.hasPointerMoved)
      ) {
        weapon.aimTargetX = Math.max(0, Math.min(ARENA_WIDTH, pointerPos.x));
        weapon.aimTargetY = Math.max(0, Math.min(ARENA_HEIGHT, pointerPos.y));
      } else {
        const projectedX = player.pos.x + Math.cos(weapon.aimAngle) * GAMEPAD_RETICLE_DISTANCE;
        const projectedY = player.pos.y + Math.sin(weapon.aimAngle) * GAMEPAD_RETICLE_DISTANCE;
        weapon.aimTargetX = Math.max(
          ARENA_MARGIN,
          Math.min(ARENA_WIDTH - ARENA_MARGIN, projectedX),
        );
        weapon.aimTargetY = Math.max(
          ARENA_MARGIN,
          Math.min(ARENA_HEIGHT - ARENA_MARGIN, projectedY),
        );
      }

      player.rotation = weapon.aimAngle;

      // Semi-auto pistol: one shot per trigger squeeze, with recoil spread
      if (!suppressCombatActions && snapshot.justPressed.triggerRight && weapon.canFire()) {
        const shotAngle = weapon.computeShotAngle();
        weapon.consumeShot();
        const muzzleX = player.pos.x + Math.cos(weapon.aimAngle) * (PLAYER_RADIUS + 10);
        const muzzleY = player.pos.y + Math.sin(weapon.aimAngle) * (PLAYER_RADIUS + 10);

        this.scene.add(
          createBulletEntity({
            x: muzzleX,
            y: muzzleY,
            angle: shotAngle,
            speed: PISTOL_BULLET_SPEED,
            damage: PISTOL_DAMAGE,
            faction: "player",
          }),
        );

        this.scene.add(createShellCasingEntity(player.pos.x, player.pos.y, weapon.aimAngle));
        this.scene.camera.shake(
          PISTOL_SHAKE_INTENSITY,
          PISTOL_SHAKE_INTENSITY,
          PISTOL_SHAKE_DURATION_MS,
        );
        this.audio.playPistolShot();
        this.state.addIntensity(0.08);
      }

      // Throw grenade (Left trigger / Right click / Space / E)
      if (!suppressCombatActions && snapshot.justPressed.triggerLeft && weapon.consumeGrenade()) {
        const startX = player.pos.x + Math.cos(weapon.aimAngle) * (PLAYER_RADIUS + 8);
        const startY = player.pos.y + Math.sin(weapon.aimAngle) * (PLAYER_RADIUS + 8);
        this.scene.add(createGrenadeEntity(startX, startY, weapon.aimAngle));
        this.audio.playGrenadeThrow();
        this.state.addIntensity(0.12);
      }
    }
  }
}
