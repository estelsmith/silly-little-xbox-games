import { clamp01Finite } from "../../shared/gameMath.ts";
import { createSvgElement } from "../../shared/hudDom.ts";
import { OBELISK_POS, SUPPLY_BEACON_COLORS } from "./constants.ts";
import type { DinoSnapshot, PrimalSnapshot, StructureKind } from "./types.ts";
import {
  DISTANT_OBELISKS,
  ISLAND_MAP_BOUNDS,
  sampleCoastRadius,
  sampleRiverCenterZ,
} from "./worldData.ts";

const MAP_SIZE = 240;

export function worldToMapCoord(
  worldX: number,
  worldZ: number,
): { readonly mx: number; readonly my: number } {
  const span = ISLAND_MAP_BOUNDS.max - ISLAND_MAP_BOUNDS.min;
  const nx = clamp01Finite((worldX - ISLAND_MAP_BOUNDS.min) / span);
  // North (+Z) is top of the map (my = 0)
  const ny = clamp01Finite((ISLAND_MAP_BOUNDS.max - worldZ) / span);
  return {
    mx: Math.round((12 + nx * (MAP_SIZE - 24)) * 10) / 10,
    my: Math.round((12 + ny * (MAP_SIZE - 24)) * 10) / 10,
  };
}

function buildCoastlinePoints(): string {
  const pts: string[] = [];
  const segments = 48;
  for (let i = 0; i < segments; i += 1) {
    const angle = (i / segments) * Math.PI * 2;
    const ux = Math.cos(angle);
    const uz = Math.sin(angle);
    const r = sampleCoastRadius(ux, uz);
    const { mx, my } = worldToMapCoord(ux * r, uz * r);
    pts.push(`${String(mx)},${String(my)}`);
  }
  return pts.join(" ");
}

function buildRiverPoints(): string {
  const pts: string[] = [];
  for (let x = -74; x <= 74; x += 8) {
    const z = sampleRiverCenterZ(x);
    const { mx, my } = worldToMapCoord(x, z);
    pts.push(`${String(mx)},${String(my)}`);
  }
  return pts.join(" ");
}

const CACHED_COASTLINE_POINTS = buildCoastlinePoints();
const CACHED_RIVER_POINTS = buildRiverPoints();

function getStructureMapColor(kind: StructureKind): string {
  switch (kind) {
    case "campfire":
    case "refining-forge":
      return "#fb923c";
    case "storage-box":
      return "#fbbf24";
    case "mortar-pestle":
    case "smithy":
      return "#cbd5e1";
    case "thatch-hut":
    case "wood-shelter":
      return "#34d399";
    case "foundation":
    case "wall":
    case "doorframe":
    case "roof":
      return "#6ee7b7";
  }
}

/**
 * Renders the live 2D holographic SVG Island Tactical Map plotting coastline, river,
 * Artifact Cave, Field Journals (discovered vs undiscovered), 3 Obelisks, Supply Beacons,
 * all 11 base structure kinds, tamed dinos, active Whistle Move-To ping, Death Cache, and player.
 */
export function buildIslandMapSvg(
  doc: Document,
  snapshot: PrimalSnapshot,
  tamedDinos: readonly DinoSnapshot[],
): Element {
  const svg = createSvgElement(doc, "svg");
  svg.setAttribute("class", "primal-map-svg");
  svg.setAttribute("viewBox", `0 0 ${String(MAP_SIZE)} ${String(MAP_SIZE)}`);
  svg.setAttribute("width", String(MAP_SIZE));
  svg.setAttribute("height", String(MAP_SIZE));
  svg.setAttribute("data-island-map", "true");

  // Holographic coordinate grid
  for (let g = 40; g < MAP_SIZE; g += 40) {
    const hLine = createSvgElement(doc, "line");
    hLine.setAttribute("x1", "0");
    hLine.setAttribute("y1", String(g));
    hLine.setAttribute("x2", String(MAP_SIZE));
    hLine.setAttribute("y2", String(g));
    hLine.setAttribute("stroke", "rgba(79, 232, 255, 0.14)");
    hLine.setAttribute("stroke-width", "0.75");
    svg.appendChild(hLine);

    const vLine = createSvgElement(doc, "line");
    vLine.setAttribute("x1", String(g));
    vLine.setAttribute("y1", "0");
    vLine.setAttribute("x2", String(g));
    vLine.setAttribute("y2", String(MAP_SIZE));
    vLine.setAttribute("stroke", "rgba(79, 232, 255, 0.14)");
    vLine.setAttribute("stroke-width", "0.75");
    svg.appendChild(vLine);
  }

  // Island shoreline silhouette sampled from sampleCoastRadius()
  const coast = createSvgElement(doc, "polygon");
  coast.setAttribute("points", CACHED_COASTLINE_POINTS);
  coast.setAttribute("fill", "#2c5f41");
  coast.setAttribute("stroke", "#d8be7b");
  coast.setAttribute("stroke-width", "3");
  coast.setAttribute("data-map-feature", "coastline");
  svg.appendChild(coast);

  // Highland Ridge & Obelisk Plateau elevation hint
  const highlands = createSvgElement(doc, "circle");
  const highPos = worldToMapCoord(0, 44);
  highlands.setAttribute("cx", String(highPos.mx));
  highlands.setAttribute("cy", String(highPos.my));
  highlands.setAttribute("r", "34");
  highlands.setAttribute("fill", "rgba(116, 132, 86, 0.45)");
  svg.appendChild(highlands);

  // Emerald Jungle turquoise river sampled from sampleRiverCenterZ()
  const river = createSvgElement(doc, "polyline");
  river.setAttribute("points", CACHED_RIVER_POINTS);
  river.setAttribute("fill", "none");
  river.setAttribute("stroke", "#35b3c4");
  river.setAttribute("stroke-width", "5");
  river.setAttribute("stroke-linecap", "round");
  river.setAttribute("data-map-feature", "river");
  svg.appendChild(river);

  // Artifact Cave entrance & glowing crystal pedestal indicator
  const cavePos = worldToMapCoord(snapshot.artifactCave.entranceX, snapshot.artifactCave.entranceZ);
  const caveMark = createSvgElement(doc, "polygon");
  caveMark.setAttribute(
    "points",
    `${String(cavePos.mx)},${String(cavePos.my - 6)} ${String(cavePos.mx + 6)},${String(cavePos.my + 4.5)} ${String(cavePos.mx - 6)},${String(cavePos.my + 4.5)}`,
  );
  caveMark.setAttribute("fill", snapshot.artifactCave.artifactReady ? "#38f0ff" : "#475569");
  caveMark.setAttribute("stroke", "#081c24");
  caveMark.setAttribute("stroke-width", "1.4");
  caveMark.setAttribute("data-map-marker", "artifact-cave");
  caveMark.setAttribute(
    "data-artifact-ready",
    snapshot.artifactCave.artifactReady ? "true" : "false",
  );
  svg.appendChild(caveMark);

  // Field Journals (discovered = gold square, undiscovered = pulsing hollow cyan diamond)
  for (const journal of snapshot.fieldJournals) {
    const pos = worldToMapCoord(journal.x, journal.z);
    const journalMark = createSvgElement(doc, "polygon");
    journalMark.setAttribute(
      "points",
      `${String(pos.mx)},${String(pos.my - 4)} ${String(pos.mx + 4)},${String(pos.my)} ${String(pos.mx)},${String(pos.my + 4)} ${String(pos.mx - 4)},${String(pos.my)}`,
    );
    journalMark.setAttribute("fill", journal.discovered ? "#facc15" : "rgba(13, 31, 41, 0.88)");
    journalMark.setAttribute("stroke", journal.discovered ? "#fef08a" : "#4fe8ff");
    journalMark.setAttribute("stroke-width", "1.3");
    journalMark.setAttribute("data-map-marker", "field-journal");
    journalMark.setAttribute("data-journal-id", journal.id);
    journalMark.setAttribute("data-discovered", journal.discovered ? "true" : "false");
    svg.appendChild(journalMark);
  }

  // Distant Red & Blue horizon Obelisk edge indicators
  for (const distOb of DISTANT_OBELISKS) {
    const clampedX = Math.max(ISLAND_MAP_BOUNDS.min, Math.min(ISLAND_MAP_BOUNDS.max, distOb.x));
    const clampedZ = Math.max(ISLAND_MAP_BOUNDS.min, Math.min(ISLAND_MAP_BOUNDS.max, distOb.z));
    const pos = worldToMapCoord(clampedX, clampedZ);
    const marker = createSvgElement(doc, "circle");
    marker.setAttribute("cx", String(pos.mx));
    marker.setAttribute("cy", String(pos.my));
    marker.setAttribute("r", "4.5");
    marker.setAttribute("fill", distOb.colorHex);
    marker.setAttribute("stroke", "#ffffff");
    marker.setAttribute("stroke-width", "1.2");
    marker.setAttribute("data-map-marker", `obelisk-${distOb.id}`);
    svg.appendChild(marker);
  }

  // Central North Green Obelisk marker
  const obPos = worldToMapCoord(OBELISK_POS.x, OBELISK_POS.z);
  const obDiamond = createSvgElement(doc, "polygon");
  obDiamond.setAttribute(
    "points",
    `${String(obPos.mx)},${String(obPos.my - 7)} ${String(obPos.mx + 6)},${String(obPos.my)} ${String(obPos.mx)},${String(obPos.my + 7)} ${String(obPos.mx - 6)},${String(obPos.my)}`,
  );
  obDiamond.setAttribute("fill", "#58ff92");
  obDiamond.setAttribute("stroke", "#ecfbff");
  obDiamond.setAttribute("stroke-width", "1.5");
  obDiamond.setAttribute("data-map-marker", "obelisk-green");
  svg.appendChild(obDiamond);

  // Active Supply Beacons
  for (const beacon of snapshot.beacons) {
    if (beacon.looted) continue;
    const pos = worldToMapCoord(beacon.x, beacon.z);
    const bMark = createSvgElement(doc, "polygon");
    bMark.setAttribute(
      "points",
      `${String(pos.mx)},${String(pos.my - 5)} ${String(pos.mx + 5)},${String(pos.my)} ${String(pos.mx)},${String(pos.my + 5)} ${String(pos.mx - 5)},${String(pos.my)}`,
    );
    bMark.setAttribute("fill", SUPPLY_BEACON_COLORS[beacon.tier]);
    bMark.setAttribute("stroke", "#081c24");
    bMark.setAttribute("stroke-width", "1");
    bMark.setAttribute("data-map-marker", "beacon");
    svg.appendChild(bMark);
  }

  // Placed Base Structures (all 11 structure kinds)
  for (const s of snapshot.structures) {
    const pos = worldToMapCoord(s.x, s.z);
    const rect = createSvgElement(doc, "rect");
    rect.setAttribute("x", String(pos.mx - 3.5));
    rect.setAttribute("y", String(pos.my - 3.5));
    rect.setAttribute("width", "7");
    rect.setAttribute("height", "7");
    rect.setAttribute("rx", "1");
    rect.setAttribute("fill", getStructureMapColor(s.kind));
    rect.setAttribute("stroke", "#081c24");
    rect.setAttribute("stroke-width", "1");
    rect.setAttribute("data-map-marker", `structure-${s.kind}`);
    svg.appendChild(rect);
  }

  // Tamed Dinosaurs
  for (const dino of tamedDinos) {
    const pos = worldToMapCoord(dino.x, dino.z);
    const dot = createSvgElement(doc, "circle");
    dot.setAttribute("cx", String(pos.mx));
    dot.setAttribute("cy", String(pos.my));
    dot.setAttribute("r", "3.5");
    dot.setAttribute("fill", "#4ade80");
    dot.setAttribute("stroke", "#052e16");
    dot.setAttribute("stroke-width", "1");
    dot.setAttribute("data-map-marker", "tamed-dino");
    svg.appendChild(dot);
  }

  // Active Whistle Move-To Ping
  if (snapshot.whistleMoveTarget) {
    const pos = worldToMapCoord(snapshot.whistleMoveTarget.x, snapshot.whistleMoveTarget.z);
    const ping = createSvgElement(doc, "circle");
    ping.setAttribute("cx", String(pos.mx));
    ping.setAttribute("cy", String(pos.my));
    ping.setAttribute("r", "4.5");
    ping.setAttribute("fill", "none");
    ping.setAttribute("stroke", "#38bdf8");
    ping.setAttribute("stroke-width", "1.8");
    ping.setAttribute("data-map-marker", "whistle-target");
    svg.appendChild(ping);
  }

  // Death Cache Beacon
  if (snapshot.deathBeacon.active) {
    const pos = worldToMapCoord(snapshot.deathBeacon.x, snapshot.deathBeacon.z);
    const mark = createSvgElement(doc, "circle");
    mark.setAttribute("cx", String(pos.mx));
    mark.setAttribute("cy", String(pos.my));
    mark.setAttribute("r", "5");
    mark.setAttribute("fill", "none");
    mark.setAttribute("stroke", "#4ade80");
    mark.setAttribute("stroke-width", "2");
    mark.setAttribute("data-map-marker", "death-beacon");
    svg.appendChild(mark);
  }

  // Player Directional Arrow (yaw = 0 faces North / -Y on map)
  const pPos = worldToMapCoord(snapshot.player.x, snapshot.player.z);
  const yawDeg = Math.round((snapshot.player.yaw * 180) / Math.PI);
  const playerArrow = createSvgElement(doc, "polygon");
  playerArrow.setAttribute("points", "0,-7 5,5 0,2 -5,5");
  playerArrow.setAttribute("fill", "#ffffff");
  playerArrow.setAttribute("stroke", "#4fe8ff");
  playerArrow.setAttribute("stroke-width", "1.4");
  playerArrow.setAttribute(
    "transform",
    `translate(${String(pPos.mx)}, ${String(pPos.my)}) rotate(${String(yawDeg)})`,
  );
  playerArrow.setAttribute("data-map-marker", "player");
  svg.appendChild(playerArrow);

  return svg;
}
