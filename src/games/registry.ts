import type { GameModule } from "../shared/types.ts";
import { gameOne } from "./game-one/index.ts";
import { gameTwo } from "./game-two/index.ts";

export const games: readonly GameModule[] = [gameOne, gameTwo];
