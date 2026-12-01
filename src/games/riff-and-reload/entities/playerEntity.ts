import { Actor, Circle, Color, GraphicsGroup, Rectangle, vec } from "excalibur";
import { HealthComponent } from "../components/healthComponent.ts";
import { WeaponComponent } from "../components/weaponComponent.ts";
import { ARENA_HEIGHT, ARENA_WIDTH, PLAYER_MAX_HP, PLAYER_RADIUS } from "../config.ts";

export function createPlayerEntity(): Actor {
  const player = new Actor({
    name: "player",
    pos: vec(ARENA_WIDTH / 2, ARENA_HEIGHT / 2),
    width: PLAYER_RADIUS * 2,
    height: PLAYER_RADIUS * 2,
    z: 20,
  });

  const body = new Circle({
    radius: PLAYER_RADIUS,
    color: Color.fromHex("#22c55e"),
    strokeColor: Color.fromHex("#dcfce7"),
    lineWidth: 3,
  });

  const barrel = new Rectangle({
    width: 18,
    height: 6,
    color: Color.fromHex("#e2e8f0"),
    strokeColor: Color.fromHex("#334155"),
    lineWidth: 1,
  });

  player.graphics.use(
    new GraphicsGroup({
      members: [
        { graphic: body, offset: vec(0, 0) },
        { graphic: barrel, offset: vec(PLAYER_RADIUS + 4, 0) },
      ],
    }),
  );

  player.addComponent(new HealthComponent(PLAYER_MAX_HP));
  player.addComponent(new WeaponComponent());

  return player;
}
