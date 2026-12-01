import { Actor, Circle, Color, GraphicsGroup, Polygon, vec } from "excalibur";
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

  const facingIndicator = new Polygon({
    points: [vec(0, 0), vec(10, 6), vec(0, 12)],
    color: Color.fromHex("#dcfce7"),
    strokeColor: Color.fromHex("#166534"),
    lineWidth: 1.5,
  });

  player.graphics.use(
    new GraphicsGroup({
      useAnchor: false,
      members: [
        { graphic: body, offset: vec(-body.width / 2, -body.height / 2) },
        {
          graphic: facingIndicator,
          offset: vec(PLAYER_RADIUS - 1, -facingIndicator.height / 2),
        },
      ],
    }),
  );

  player.addComponent(new HealthComponent(PLAYER_MAX_HP));
  player.addComponent(new WeaponComponent());

  return player;
}
