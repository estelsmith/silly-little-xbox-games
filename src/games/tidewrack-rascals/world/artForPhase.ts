import type { AnyArtId } from "../art/artRegistry.ts";
import { MAX_CREW } from "../config.ts";
import type { AnimalPose, GameState, JobId, RivalPose, SpeciesId } from "../contracts.ts";

const POSES: readonly AnimalPose[] = ["stand", "step", "climb", "work", "dizzy"];
const RIVAL_POSES: readonly RivalPose[] = ["stand", "step", "hit"];
const JOBS: readonly JobId[] = ["guns", "patch", "bail", "bash", "sails", "eat", "sing"];
function animalArt(species: SpeciesId): AnyArtId[] {
  return POSES.flatMap((pose): AnyArtId[] => [
    `animal/${species}/${pose}/0`,
    `animal/${species}/${pose}/1`,
  ]);
}

function captainArt(): AnyArtId[] {
  return POSES.flatMap((pose): AnyArtId[] => [`captain/${pose}/0`, `captain/${pose}/1`]);
}

function raftArt(state: GameState): AnyArtId[] {
  return state.run.raft.parts.flatMap(({ kind }): AnyArtId[] => [
    `part/${kind}/whole`,
    `part/${kind}/cracked`,
    `part/${kind}/wrecked`,
  ]);
}

function crewArt(state: GameState): AnyArtId[] {
  return [
    ...captainArt(),
    ...state.run.crew.slice(0, MAX_CREW).flatMap((member) => animalArt(member.species)),
    "set/bubble",
    ...JOBS.map((job): AnyArtId => `icon/${job}`),
  ];
}

function rivalArt(state: GameState): AnyArtId[] {
  const rival = state.duel?.rival;
  return rival ? RIVAL_POSES.map((pose): AnyArtId => `rival/${rival}/${pose}`) : [];
}

function duelArt(state: GameState): AnyArtId[] {
  const rival = state.duel?.rival ?? "stoats";
  const guns: AnyArtId[] = [
    "gun/lobber/base",
    "gun/lobber/barrel",
    "gun/doubleBass/base",
    "gun/doubleBass/barrel",
    "prop/fruit",
    "prop/bigFruit",
    "prop/landingMarker",
    "prop/ladle",
  ];
  if (state.phase === "finale" || rival === "wrens") {
    guns.push(
      "hull/mill",
      "hull/stilt",
      "hull/stiltBroken",
      "hull/pin",
      "hull/pinBroken",
      "prop/hester",
      "prop/ciderBarrel",
    );
  } else {
    guns.push(`hull/${rival}`, "hull/gun", "hull/gunBroken", "prop/paperwork");
  }
  return [...guns, ...rivalArt(state)];
}

/** Everything the coming phase may show, backdrop strips aside: the sea view prints those. */
export function artForPhase(state: GameState): readonly AnyArtId[] {
  const common = [...raftArt(state), ...crewArt(state)];
  switch (state.phase) {
    case "sailing":
      return [...common, "prop/crate", "prop/plank", "prop/driftFruit", "prop/hook"];
    case "fight":
    case "finale":
      return [...common, ...duelArt(state)];
    case "brawl":
      return [...common, ...rivalArt(state), "prop/ladle", "prop/gangplank"];
    case "dig":
      return [
        ...common,
        "set/groundTopA",
        "set/groundTopB",
        "set/groundFill",
        "prop/digMound",
        "prop/digHole",
        "prop/chest",
        "prop/goose",
        "prop/gooseWithChest",
        "prop/weathervane",
        "prop/hedge",
        "prop/bigFruit",
        "prop/landingMarker",
      ];
    default:
      return common;
  }
}
