/** Seven one-time hints. Each waits its turn, and goes away once the thing has been done. */
import { HINT_SEC } from "../config.ts";
import type { GameState, HintId, SimEvent } from "../contracts.ts";
import { canGrapnel } from "./duel.ts";
import { needsPatch } from "./raft.ts";

const ORDER: readonly HintId[] = ["station", "grapnel", "patch", "hook", "build", "whistle", "dig"];

function isWanted(state: GameState, hint: HintId): boolean {
  const { phase, phaseSec, run } = state;
  switch (hint) {
    case "hook":
      return phase === "sailing" && phaseSec >= 2;
    case "build":
      return phase === "sailing" && phaseSec >= 12;
    case "patch":
      return (
        (phase === "sailing" || phase === "fight") &&
        run.raft.parts.some((part) => needsPatch(part))
      );
    case "station":
      return phase === "fight" && phaseSec >= 0.5;
    case "whistle":
      return phase === "fight" && phaseSec >= 15;
    case "grapnel":
      return canGrapnel(state);
    case "dig":
      return phase === "dig" && phaseSec >= 0.5;
  }
}

function isDone(state: GameState, hint: HintId): boolean {
  const { captain, dig } = state;
  switch (hint) {
    case "hook":
      return captain.hook.active;
    case "patch":
      return captain.work === "patch";
    case "station":
      return captain.stationPartId >= 0;
    case "dig":
      return dig?.spots.some((spot) => spot.progress > 0) ?? true;
    default:
      return false;
  }
}

export function clearHint(state: GameState, hint: HintId): void {
  if (state.hint === hint) {
    state.hint = null;
    state.hintSec = 0;
  }
}

export function stepHints(state: GameState, dtSec: number, out: SimEvent[]): void {
  const { hint, run } = state;
  if (hint !== null) {
    state.hintSec += dtSec;
    if (state.hintSec >= HINT_SEC || isDone(state, hint)) {
      clearHint(state, hint);
    }
    return;
  }
  if (run.hintsSeen.length >= ORDER.length) {
    return;
  }
  for (const next of ORDER) {
    if (!run.hintsSeen.includes(next) && isWanted(state, next)) {
      run.hintsSeen.push(next);
      state.hint = next;
      state.hintSec = 0;
      out.push({ type: "hintShown", hint: next });
      return;
    }
  }
}
