import type { GameModule } from "../shared/types.ts";
import { gameTwo } from "./game-two/index.ts";
import { riffAndReload } from "./riff-and-reload/index.ts";

export const games: readonly GameModule[] = [riffAndReload, gameTwo];
