/** Picks the two things worth showing at the bottom right, and words them. */
import type { InlineHintToken } from "../../../shared/xboxIcons.ts";
import { RETREAT_AFTER_SEC, RETREAT_SCRAP_LOSS } from "../config.ts";
import type { DeviceKind, GameState } from "../contracts.ts";
import { captainWorkChoice, gunInReach } from "../simulation/captain.ts";
import { canCastOff, gooseInReach } from "../simulation/dig.ts";
import { contextPrompt } from "../simulation/voyage.ts";
import { promptTokens } from "./prompts.ts";

type PlayPrompt =
  | "none"
  | "soggy"
  | "hook"
  | "patch"
  | "bail"
  | "bash"
  | "unjam"
  | "board"
  | "man"
  | "fire"
  | "leave"
  | "flee"
  | "build"
  | "crew"
  | "swing"
  | "hop"
  | "shoo"
  | "dig"
  | "carry"
  | "endDig";

export interface PromptPair {
  first: PlayPrompt;
  second: PlayPrompt;
}

function canFlee(state: GameState): boolean {
  return state.phase === "fight" && (state.duel?.elapsedSec ?? 0) >= RETREAT_AFTER_SEC;
}

function pickSailing(state: GameState, out: PromptPair): void {
  const next = contextPrompt(state);
  if (next === "hook" || next === "patch" || next === "bail") {
    out.first = next;
    out.second = "build";
  } else {
    out.first = "build";
    out.second = "crew";
  }
}

function pickFight(state: GameState, out: PromptPair): void {
  const stationed = state.captain.stationPartId >= 0;
  const spare: PlayPrompt = stationed ? "fire" : canFlee(state) ? "flee" : "crew";
  out.second = spare;
  switch (contextPrompt(state)) {
    case "unjam":
      out.first = "unjam";
      return;
    case "swing":
      out.first = "bash";
      return;
    case "grapnel":
      out.first = "board";
      if (!stationed && gunInReach(state, false)) {
        out.second = "man";
      }
      return;
    case "patch":
      out.first = "patch";
      return;
    case "bail":
      out.first = "bail";
      return;
    case "station":
      if (stationed) {
        out.first = "fire";
        out.second = "leave";
      } else {
        out.first = "man";
        if (!canFlee(state) && captainWorkChoice(state) === "bail") {
          out.second = "bail";
        }
      }
      return;
    default:
      out.first = spare;
      out.second = spare === "crew" ? "none" : "crew";
  }
}

/** Fills `out` rather than returning a new pair, because it runs every frame. */
export function pickPrompts(state: GameState, out: PromptPair): PromptPair {
  const { captain, dig, phase } = state;
  out.first = "none";
  out.second = "none";
  if (phase === "brawl") {
    out.first = "swing";
    out.second = "hop";
  } else if (phase === "dig" && dig) {
    const moored = canCastOff(dig);
    const context = contextPrompt(state) === "dig";
    out.first = context ? (gooseInReach(dig) ? "shoo" : "dig") : moored ? "endDig" : "hop";
    out.second = dig.carried > 0 ? "carry" : context ? (moored ? "endDig" : "hop") : "none";
  } else if (captain.soggySec > 0) {
    out.first = "soggy";
  } else if (phase === "sailing") {
    pickSailing(state, out);
  } else if (phase === "fight" || phase === "finale") {
    pickFight(state, out);
  }
  return out;
}

export function fleeCost(state: GameState): number {
  return Math.ceil(state.run.scrap * RETREAT_SCRAP_LOSS);
}

export function playPromptTokens(
  prompt: PlayPrompt,
  device: DeviceKind,
  fleeScrap: number,
): readonly InlineHintToken[] {
  const on = (action: Parameters<typeof promptTokens>[0]): readonly InlineHintToken[] =>
    promptTokens(action, device);
  switch (prompt) {
    case "none":
      return [];
    case "soggy":
      return ["Overboard! Back in a tick"];
    case "hook":
      return [...on("fire"), " Hook it"];
    case "patch":
      return ["Hold ", ...on("work"), " Patch"];
    case "bail":
      return ["Hold ", ...on("work"), " Bail"];
    case "bash":
      return ["Hold ", ...on("work"), " Bash them"];
    case "unjam":
      return [...on("use"), " Unjam the gun"];
    case "board":
      return [...on("special"), " Board them"];
    case "man":
      return [...on("use"), " Man the gun"];
    case "fire":
      return ["Aim, hold ", ...on("fire"), " Fire"];
    case "leave":
      return [...on("use"), " Leave the gun"];
    case "flee":
      return [
        "Hold ",
        ...on("back"),
        fleeScrap > 0 ? ` Flee, -${String(fleeScrap)} scrap` : " Flee",
      ];
    case "build":
      return [...on("build"), " Build"];
    case "crew":
      return [...on("crew"), " Crew"];
    case "swing":
      return [...on("work"), " Swing. Hold for a wallop"];
    case "hop":
      return [...on("use"), " Hop"];
    case "shoo":
      return [...on("work"), " Shoo the goose"];
    case "dig":
      return ["Hold ", ...on("work"), " Dig"];
    case "carry":
      return ["Raft is to the left"];
    case "endDig":
      return [...on("use"), " Cast off"];
  }
}
