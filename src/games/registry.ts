import type { CustomGameContext, GameContext, GameModule } from "../shared/types.ts";
import primalSurvivalPreviewUrl from "./primal-survival/preview.svg";
import caliberKeepPreviewUrl from "./caliber-keep/preview.svg";
import hellbreakerPreviewUrl from "./hellbreaker/preview.svg";
import highwayInterceptorPreviewUrl from "./highway-interceptor/preview.svg";
import hoppersCrossingPreviewUrl from "./hoppers-crossing/preview.svg";
import imDigginYourHolePreviewUrl from "./im-diggin-your-hole/preview.svg";
import mecchaChameleonPreviewUrl from "./meccha-chameleon/preview.svg";
import nightOfTheShapePreviewUrl from "./night-of-the-shape/preview.svg";
import paintTheBarRedPreviewUrl from "./paint-the-bar-red/preview.svg";
import riffAndReloadPreviewUrl from "./riff-and-reload/preview.svg";
import scheduleOnePreviewUrl from "./schedule-one/preview.svg";
import squirrelWithAGunPreviewUrl from "./squirrel-with-a-gun/preview.svg";
import teardownPreviewUrl from "./teardown/preview.svg";
import tidewrackRascalsPreviewUrl from "./tidewrack-rascals/preview.svg";
import sludgeSquadPreviewUrl from "./sludge-squad/preview.svg";

export const games: readonly GameModule[] = [
  {
    id: "riff-and-reload",
    title: "Riff & Reload",
    description:
      "1–2P local co-op heavy metal twin-stick shooter. Master active reloads, dash & amp blasts, unlock weapons & perks, and battle huge bosses.",
    previewImage: riffAndReloadPreviewUrl,
    async createScene(context: GameContext) {
      const { createRiffAndReloadScene } = await import("./riff-and-reload/index.ts");
      return createRiffAndReloadScene(context);
    },
  },
  {
    id: "highway-interceptor",
    title: "Highway Interceptor",
    description:
      "High-speed spy pursuit up a 4-lane coastal highway. Ram rivals off the road, dodge civilian traffic, and dock the Weapons Van for heavy gadgets.",
    previewImage: highwayInterceptorPreviewUrl,
    async createScene(context: GameContext) {
      const { createHighwayInterceptorScene } = await import("./highway-interceptor/index.ts");
      return createHighwayInterceptorScene(context);
    },
  },
  {
    id: "hoppers-crossing",
    title: "Hopper's Crossing",
    description:
      "Classic arcade crossing across 5 highway lanes and a rushing river. Ride logs & diving turtles, dodge crocs & snakes, and fill 5 lily-pad bays.",
    previewImage: hoppersCrossingPreviewUrl,
    async createScene(context: GameContext) {
      const { createHoppersCrossingScene } = await import("./hoppers-crossing/index.ts");
      return createHoppersCrossingScene(context);
    },
  },
  {
    id: "im-diggin-your-hole",
    title: "I'm Diggin' Your Hole",
    description:
      "3D first-person backyard excavation. Carve deep voxel tunnels, unearth buried loot, upgrade your rig & jetpack at the shed, and find the 811 Vault.",
    previewImage: imDigginYourHolePreviewUrl,
    runtime: "babylon",
    async mount(container: HTMLElement, context: CustomGameContext) {
      const { mountImDigginYourHole } = await import("./im-diggin-your-hole/index.ts");
      return mountImDigginYourHole(container, context);
    },
  },
  {
    id: "night-of-the-shape",
    title: "Night of the Shape",
    description:
      "3D Halloween stealth slasher. Creep through a foggy suburban town as a masked killer, stalk behind hedges, and pick off all 12 townspeople.",
    previewImage: nightOfTheShapePreviewUrl,
    runtime: "babylon",
    async mount(container: HTMLElement, context: CustomGameContext) {
      const { mountNightOfTheShape } = await import("./night-of-the-shape/index.ts");
      return mountNightOfTheShape(container, context);
    },
  },
  {
    id: "paint-the-bar-red",
    title: "Paint the Bar Red",
    description:
      "3D first-person voxel bar-brawler. Ignite a free-for-all roadhouse brawl with bottles, pool cues, chairs, timed parries, kicks, and rage powers.",
    previewImage: paintTheBarRedPreviewUrl,
    runtime: "babylon",
    async mount(container: HTMLElement, context: CustomGameContext) {
      const { mountPaintTheBarRed } = await import("./paint-the-bar-red/index.ts");
      return mountPaintTheBarRed(container, context);
    },
  },
  {
    id: "squirrel-with-a-gun",
    title: "Squirrel With a Gun",
    description:
      "3D suburban sandbox action-platformer. Recoil-jetpack across rooftops with oversized firearms, disarm Men-in-Black Agents with slow-mo takedowns, and steal 6 Golden Acorns.",
    previewImage: squirrelWithAGunPreviewUrl,
    runtime: "babylon",
    async mount(container: HTMLElement, context: CustomGameContext) {
      const { mountSquirrelWithAGun } = await import("./squirrel-with-a-gun/index.ts");
      return mountSquirrelWithAGun(container, context);
    },
  },
  {
    id: "schedule-one",
    title: "Schedule I",
    description:
      "3D first-person Hyland Point street-empire sim. Grow botanicals under purple LEDs, mix absurd custom strains, deal via smartphone, cruise on a skateboard, and dodge curfew cops.",
    previewImage: scheduleOnePreviewUrl,
    runtime: "babylon",
    async mount(container: HTMLElement, context: CustomGameContext) {
      const { mountScheduleOne } = await import("./schedule-one/index.ts");
      return mountScheduleOne(container, context);
    },
  },
  {
    id: "meccha-chameleon",
    title: "Meccha Chameleon",
    description:
      "3D camouflage hide-and-seek comedy. Paint your marshmallow body with color, patterns & gloss, strike 8 poses or stick to walls to fool the Seeker—or grab the Painted Shotgun to hunt them down.",
    previewImage: mecchaChameleonPreviewUrl,
    runtime: "babylon",
    async mount(container: HTMLElement, context: CustomGameContext) {
      const { mountMecchaChameleon } = await import("./meccha-chameleon/index.ts");
      return mountMecchaChameleon(container, context);
    },
  },
  {
    id: "sludge-squad",
    title: "Sludge Squad",
    description:
      "3D 80s horror FPS & off-road horde shooter. Blast glowing-eyed zombies, drive the armored Maverick 4x4 with a steel winch & EMP, and slay the Slob Abomination.",
    previewImage: sludgeSquadPreviewUrl,
    runtime: "babylon",
    async mount(container: HTMLElement, context: CustomGameContext) {
      const { mountSludgeSquad } = await import("./sludge-squad/index.ts");
      return mountSludgeSquad(container, context);
    },
  },
  {
    id: "caliber-keep",
    title: "Caliber Keep",
    description:
      "Bullet-hell dungeon-crawler roguelike. Choose from 4 Raiders, dodge-roll through neon bullet curtains, flip wooden tables for cover, fire Blanks, loot chests & Bram's Armory, and defeat 8 Chamber Bosses across 5 procedural Chambers.",
    previewImage: caliberKeepPreviewUrl,
    async createScene(context: GameContext) {
      const { createCaliberKeepScene } = await import("./caliber-keep/index.ts");
      return createCaliberKeepScene(context);
    },
  },
  {
    id: "primal-survival",
    title: "Primal Survival",
    description:
      "3D prehistoric island survival & dinosaur taming. Gather resources, craft primitive gear & thatch shelters, knock out & ride dinosaurs, and ascend the Ancient Obelisk.",
    previewImage: primalSurvivalPreviewUrl,
    runtime: "babylon",
    async mount(container: HTMLElement, context: CustomGameContext) {
      const { mountPrimalSurvival } = await import("./primal-survival/index.ts");
      return mountPrimalSurvival(container, context);
    },
  },
  {
    id: "teardown",
    title: "Teardown",
    description:
      "3D voxel demolition heist sandbox. Carve brick walls, melt steel bars, place plank ramps, drive heavy dump trucks, and beat the 60s alarm to the Escape Van.",
    previewImage: teardownPreviewUrl,
    runtime: "babylon",
    async mount(container: HTMLElement, context: CustomGameContext) {
      const { mountTeardown } = await import("./teardown/index.ts");
      return mountTeardown(container, context);
    },
  },
  {
    id: "tidewrack-rascals",
    title: "Tidewrack Rascals",
    description:
      "Bolt a raft together from doors and bathtubs, whistle a daft animal crew into action, and lob fruit at rivals before a very tidy heron drains the sea.",
    previewImage: tidewrackRascalsPreviewUrl,
    async createScene(context: GameContext) {
      const { createTidewrackRascalsScene } = await import("./tidewrack-rascals/index.ts");
      return createTidewrackRascalsScene(context);
    },
  },
  {
    id: "hellbreaker",
    title: "Hellbreaker",
    description:
      "3D dark-medieval first-person siege shooter. Wield the serrated Shield Saw to parry Green Hell Surges and stun Hell Knights, blast demons with the Combat Shotgun, and crush waves with the Power Gauntlet.",
    previewImage: hellbreakerPreviewUrl,
    runtime: "babylon",
    async mount(container: HTMLElement, context: CustomGameContext) {
      const { mountHellbreaker } = await import("./hellbreaker/index.ts");
      return mountHellbreaker(container, context);
    },
  },
];
