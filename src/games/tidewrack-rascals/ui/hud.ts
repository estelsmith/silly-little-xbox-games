/** Everything on screen while the raft is under way: sailing, fighting and the finale. */
import { INK } from "../art/palette.ts";
import { drawArt } from "../art/artRegistry.ts";
import { drawPaperPanel, drawPaperText } from "../art/paperUi.ts";
import {
  BASS_RELOAD,
  CAPTAIN_GRIT,
  CAPTAIN_RELOAD,
  CREW_RELOAD,
  EAT_BELOW,
  MAX_CREW,
  PULL_METER_SEC,
  RETREAT_HOLD_SEC,
  SAFETY_BAIL_ON,
  WREN_HOLD_SEC,
  WREN_KO_GOAL,
} from "../config.ts";
import type { CrewMember, DeviceKind, GameState, WhistleId } from "../contracts.ts";
import { crewFace, isRaftPhase } from "../simulation/crew.ts";
import { currentNode } from "../simulation/dig.ts";
import { regionSpec } from "../simulation/duel.ts";
import { findPart } from "../simulation/raft.ts";
import { countHoles } from "../simulation/water.ts";
import { NODE_NAMES, RIVAL_NAMES, WHISTLES, plural, unmetText } from "./forecast.ts";
import type { PaperBar, PaperCard } from "./paperCard.ts";
import { fleeCost, pickPrompts, playPromptTokens, type PromptPair } from "./playPrompts.ts";
import { drawHint, measureHint } from "./prompts.ts";
import { PaperLayer, Z_HUD, Z_PURSE } from "./screen.ts";

const TAG_W = 76;
const TAG_H = 84;
const TAG_STEP = 84;
const FLAGS = 10;
const ROSE_FADE_SEC = 4;
const ROSE_FADED = 0.4;
const RIVAL_X = 816;
const RIVAL_W = 400;
/** The mill needs the top right corner: its card is narrower and ends short of the roof. */
const FINALE_X = 486;
const FINALE_W = 344;
const MONEY = ["pips", "scrap", "grub"] as const;

/** Pips, scrap and grub. Shared by play and by every screen where money matters. */
export class Purse extends PaperLayer {
  private purse: PaperCard | null = null;
  private pips = 0;
  private scrap = 0;
  private grub = 0;

  build(): void {
    this.purse = this.card({
      name: "purse",
      x: 896,
      y: 40,
      w: 320,
      h: 56,
      z: Z_PURSE,
      draw: (ctx) => {
        drawPaperPanel(ctx, 0, 0, 320, 56, { key: "purse", fill: "card" });
        const values = [this.pips, this.scrap, this.grub];
        MONEY.forEach((icon, index) => {
          const value = values[index] ?? 0;
          const x = 8 + index * 103;
          drawArt(ctx, `icon/${icon}`, x + 19, 28, 0.78);
          drawPaperText(ctx, String(value), x + 39, 29, {
            size: 30,
            ink: "ink",
            bold: true,
            maxWidth: 54,
          });
        });
      },
    });
  }

  sync(state: GameState): void {
    const { pips, scrap, grub } = state.run;
    this.pips = pips;
    this.scrap = scrap;
    this.grub = grub;
    this.purse?.setVisible(this.shown);
    this.purse?.put(pips).put(scrap).put(grub).sync();
  }
}

/** The crew on a line, top left. Also shown on the beach and in a brawl. */
export class WashingLine extends PaperLayer {
  private readonly tags: PaperCard[] = [];
  private line: PaperCard | null = null;
  private crew: readonly CrewMember[] = [];
  /** Ashore and in a brawl nobody has a job, so the tags show faces only. */
  private working = false;

  build(): void {
    this.line = this.card({
      name: "line",
      x: 56,
      y: 38,
      w: TAG_STEP * MAX_CREW,
      h: 22,
      z: Z_HUD,
      draw: (ctx) => {
        const end = this.crew.length * TAG_STEP + 6;
        ctx.strokeStyle = INK.ink;
        ctx.lineWidth = 7;
        ctx.beginPath();
        ctx.moveTo(0, 2);
        ctx.quadraticCurveTo(end / 2, 14, end, 2);
        ctx.stroke();
        ctx.strokeStyle = INK.cream;
        ctx.lineWidth = 3;
        ctx.stroke();
      },
    });
    for (let i = 0; i < MAX_CREW; i += 1) {
      this.tags.push(
        this.card({
          name: `tag-${String(i)}`,
          x: 64 + i * TAG_STEP,
          y: 46,
          w: TAG_W,
          h: TAG_H,
          z: Z_HUD + 1,
          draw: (ctx) => {
            const member = this.crew[i];
            if (member) {
              drawTag(ctx, member, this.working);
            }
          },
        }),
      );
    }
  }

  sync(state: GameState): void {
    const { crew } = state.run;
    this.crew = crew;
    this.working = isRaftPhase(state.phase);
    this.line?.setVisible(this.shown);
    this.line?.put(crew.length).sync();
    for (let i = 0; i < this.tags.length; i += 1) {
      const member = crew[i];
      const tag = this.tags[i];
      tag?.setVisible(this.shown && member !== undefined);
      if (member) {
        tag
          ?.put(member.id)
          .put(member.species)
          .put(crewFace(member))
          .put(this.working ? member.assignment.job : null)
          .put(member.belly < EAT_BELOW)
          .put(member.soggySec > 0)
          .sync();
      }
    }
  }
}

function drawTag(ctx: CanvasRenderingContext2D, member: CrewMember, working: boolean): void {
  const soggy = member.soggySec > 0;
  ctx.save();
  if (soggy) {
    // Hung up by the ankles to dry.
    ctx.translate(TAG_W, TAG_H);
    ctx.rotate(Math.PI);
  }
  drawPaperPanel(ctx, 0, 0, TAG_W, TAG_H, {
    key: `tag-${String(member.id)}`,
    fill: soggy ? "foam" : "card",
  });
  drawArt(ctx, `face/${member.species}/${crewFace(member)}`, TAG_W / 2, working ? 32 : 42, 0.92);
  ctx.restore();
  if (!soggy) {
    if (working) {
      drawArt(ctx, `icon/${member.assignment.job}`, 22, 68, 0.62);
    }
    if (working && member.belly < EAT_BELOW && member.assignment.job !== "eat") {
      drawArt(ctx, "icon/eat", 56, 68, 0.62);
    }
    // Two pegs, so the tag belongs to the line.
    ctx.fillStyle = INK.mustard;
    ctx.strokeStyle = INK.ink;
    ctx.lineWidth = 2;
    for (const x of [16, TAG_W - 22]) {
      ctx.beginPath();
      ctx.rect(x, -7, 6, 15);
      ctx.fill();
      ctx.stroke();
    }
  }
}

const PETALS: readonly {
  readonly whistle: Exclude<WhistleId, "steady">;
  readonly x: number;
  readonly y: number;
}[] = [
  { whistle: "allHands", x: 60, y: 0 },
  { whistle: "shipshape", x: 120, y: 38 },
  { whistle: "takeFive", x: 60, y: 76 },
  { whistle: "repel", x: 0, y: 38 },
];
const PETAL_W = 58;
const PETAL_H = 36;

export class RaftHud extends PaperLayer {
  private readonly prompts: PromptPair = { first: "none", second: "none" };
  private state: GameState | null = null;
  private device: DeviceKind = "gamepad";
  private water = 0;
  private holes = 0;
  private flags = 0;
  private whistle: WhistleId = "steady";
  private roseSec = 0;
  private fleeing = false;
  /** Somebody is at the job already, just not enough of them. */
  private isUnmetStarted = false;
  private gunReady = true;

  private bottle: PaperCard | null = null;
  private waterFill: PaperBar | null = null;
  private rose: PaperCard | null = null;
  private leg: PaperCard | null = null;
  private legFill: PaperBar | null = null;
  private rival: PaperCard | null = null;
  private pullFill: PaperBar | null = null;
  private captainCard: PaperCard | null = null;
  private captainFill: PaperBar | null = null;
  private pawsCard: PaperCard | null = null;
  private pawsFill: PaperBar | null = null;
  private promptCard: PaperCard | null = null;

  build(): void {
    this.bottle = this.card({
      name: "bottle",
      x: 64,
      y: 568,
      w: 240,
      h: 112,
      z: Z_HUD,
      draw: (ctx) => {
        this.drawBottle(ctx);
      },
    });
    this.waterFill = this.bar({
      name: "water",
      x: 80,
      y: 598,
      w: 36,
      h: 70,
      z: Z_HUD + 1,
      ink: "teal",
      upwards: true,
    });
    this.rose = this.card({
      name: "rose",
      x: 540,
      y: 568,
      w: 344,
      h: 112,
      z: Z_HUD,
      draw: (ctx) => {
        this.drawRose(ctx);
      },
    });
    this.leg = this.card({
      name: "leg",
      x: 500,
      y: 40,
      w: 380,
      h: 64,
      z: Z_HUD,
      draw: (ctx) => {
        this.drawLeg(ctx);
      },
    });
    this.legFill = this.bar({
      name: "leg-fill",
      x: 516,
      y: 84,
      w: 348,
      h: 10,
      z: Z_HUD + 1,
      ink: "teal",
    });
    this.rival = this.card({
      name: "rival",
      x: RIVAL_X,
      y: 40,
      w: RIVAL_W,
      h: 88,
      z: Z_HUD,
      draw: (ctx) => {
        this.drawRival(ctx);
      },
    });
    this.pullFill = this.bar({
      name: "pull-fill",
      x: FINALE_X + FINALE_W - 204,
      y: 98,
      w: 190,
      h: 16,
      z: Z_HUD + 1,
      ink: "coral",
    });
    this.captainCard = this.card({
      name: "captain",
      x: 314,
      y: 568,
      w: 216,
      h: 52,
      z: Z_HUD,
      draw: (ctx) => {
        this.drawMeter(ctx, "Captain");
      },
    });
    this.captainFill = this.meterFill("captain-fill", 568);
    this.pawsCard = this.card({
      name: "paws",
      x: 314,
      y: 628,
      w: 216,
      h: 52,
      z: Z_HUD,
      draw: (ctx) => {
        this.drawPaws(ctx);
      },
    });
    this.pawsFill = this.meterFill("paws-fill", 628);
    this.promptCard = this.card({
      name: "prompts",
      x: 892,
      y: 568,
      w: 324,
      h: 112,
      z: Z_HUD,
      draw: (ctx) => {
        drawPromptRows(ctx, this.prompts, this.device, this.state ? fleeCost(this.state) : 0);
      },
    });
  }

  private meterFill(name: string, y: number): PaperBar {
    return this.bar({ name, x: 326, y: y + 34, w: 192, h: 9, z: Z_HUD + 1, ink: "teal" });
  }

  step(dtSec: number): void {
    this.roseSec += dtSec;
  }

  /** For screenshots: the rose is always shown at full strength. */
  override settle(): void {
    super.settle();
    this.roseSec = 0;
  }

  sync(state: GameState): void {
    this.state = state;
    this.device = this.ui.deps.getDevice();
    const { run, duel, captain, phase } = state;
    const raft = this.shown && isRaftPhase(phase);
    this.syncWater(state, raft);
    this.syncRose(state, raft);

    const sailing = raft && phase === "sailing";
    this.leg?.setVisible(sailing);
    this.legFill?.setVisible(sailing);
    if (state.sailing) {
      const { remainingSec, totalSec } = state.sailing;
      this.leg
        ?.put(Math.ceil(remainingSec))
        .put(currentNode(run)?.id ?? null)
        .sync();
      this.legFill?.setRatio(1 - remainingSec / totalSec);
    }

    this.rival?.setVisible(raft && duel !== null);
    this.pullFill?.setVisible(raft && duel?.isFinale === true && run.finaleStage === 2);
    if (duel) {
      this.syncRival(state);
    }

    const wobbly = captain.soggySec > 0 || captain.grit < CAPTAIN_GRIT;
    this.captainCard?.setVisible(raft && wobbly);
    this.captainFill?.setVisible(raft && wobbly);
    this.captainCard?.put(captain.soggySec > 0).sync();
    this.captainFill?.setRatio(captain.soggySec > 0 ? 0 : captain.grit / CAPTAIN_GRIT);
    this.captainFill?.setInk(captain.grit < CAPTAIN_GRIT * 0.35 ? "coral" : "teal");
    this.syncPaws(state, raft);

    pickPrompts(state, this.prompts);
    this.promptCard?.setVisible(raft && this.prompts.first !== "none");
    this.promptCard
      ?.put(this.prompts.first)
      .put(this.prompts.second)
      .put(this.device)
      .put(fleeCost(state))
      .sync();
  }

  private syncWater(state: GameState, raft: boolean): void {
    const { run } = state;
    this.water = Math.round(run.water);
    this.holes = countHoles(run.raft);
    this.bottle?.setVisible(raft);
    this.waterFill?.setVisible(raft);
    this.bottle?.put(this.water).put(run.corks).put(this.holes).sync();
    this.waterFill?.setRatio(run.water / 100);
  }

  private syncRose(state: GameState, raft: boolean): void {
    const { rose } = this;
    if (!rose) {
      return;
    }
    if (state.run.whistle !== this.whistle) {
      this.whistle = state.run.whistle;
      this.roseSec = 0;
    }
    rose.setVisible(raft);
    rose.put(this.whistle).put(this.device).sync();
    const opacity = state.duel === null && this.roseSec > ROSE_FADE_SEC ? ROSE_FADED : 1;
    if (rose.actor.graphics.opacity !== opacity) {
      rose.actor.graphics.opacity = opacity;
    }
  }

  private syncRival(state: GameState): void {
    const { duel, run } = state;
    const { rival } = this;
    if (!duel || !rival) {
      return;
    }
    rival.shift(duel.isFinale ? FINALE_X - RIVAL_X : 0, 0);
    rival
      .put(duel.rival)
      .put(duel.danger)
      .put(duel.isFinale ? run.finaleStage : -1);
    if (!duel.isFinale) {
      this.flags = Math.ceil((duel.nerve / duel.nerveMax) * FLAGS);
      rival.put(this.flags).sync();
      return;
    }
    if (run.finaleStage === 1) {
      rival.put(duel.boardersKnockedOut).put(Math.ceil(WREN_HOLD_SEC - duel.stageSec));
    } else {
      for (const target of duel.targets) {
        rival.put(Math.ceil((target.hp / target.maxHp) * FLAGS));
      }
    }
    rival.sync();
    this.pullFill?.setRatio(duel.stageSec / PULL_METER_SEC);
  }

  /** One spare plaque: fleeing, then nobody free, then the gun the captain is at. */
  private syncPaws(state: GameState, raft: boolean): void {
    const { captain, duel, run, unmetJob } = state;
    const gun = captain.stationPartId >= 0 ? findPart(run.raft, captain.stationPartId) : null;
    this.fleeing = (duel?.retreatHoldSec ?? 0) > 0;
    const showGun = !this.fleeing && unmetJob === null && gun !== null;
    this.pawsCard?.setVisible(raft && (this.fleeing || unmetJob !== null || gun !== null));
    this.pawsFill?.setVisible(raft && (this.fleeing || showGun));
    if (this.fleeing) {
      this.pawsFill?.setRatio((duel?.retreatHoldSec ?? 0) / RETREAT_HOLD_SEC);
      this.pawsFill?.setInk("coral");
    } else if (gun) {
      const full =
        gun.kind === "doubleBass"
          ? BASS_RELOAD
          : Math.max(CAPTAIN_RELOAD, Math.min(gun.reloadSec, CREW_RELOAD));
      this.gunReady = gun.reloadSec <= 0;
      this.pawsFill?.setRatio(1 - gun.reloadSec / full);
      this.pawsFill?.setInk(this.gunReady ? "moss" : "mustard");
    }
    this.isUnmetStarted = run.crew.some(
      ({ assignment, soggySec }) => assignment.job === unmetJob && soggySec <= 0,
    );
    this.pawsCard
      ?.put(this.fleeing)
      .put(unmetJob)
      .put(this.isUnmetStarted)
      .put(gun?.id ?? null)
      .put(this.gunReady)
      .sync();
  }

  private drawBottle(ctx: CanvasRenderingContext2D): void {
    drawPaperPanel(ctx, 0, 0, 240, 112, {
      key: "bottle",
      fill: this.water >= SAFETY_BAIL_ON ? "coral" : "card",
    });
    // Glass: neck, shoulders, then the straight part that the fill sits in.
    ctx.fillStyle = INK.cream;
    ctx.strokeStyle = INK.ink;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(27, 8);
    ctx.lineTo(41, 8);
    ctx.lineTo(41, 18);
    ctx.lineTo(54, 29);
    ctx.lineTo(54, 102);
    ctx.lineTo(14, 102);
    ctx.lineTo(14, 29);
    ctx.lineTo(27, 18);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    drawPaperText(ctx, "Water", 70, 24, { size: 22, ink: "ink", bold: true });
    drawPaperText(ctx, String(this.water), 226, 24, {
      size: 32,
      ink: "ink",
      bold: true,
      align: "right",
    });
    const corks = this.state?.run.corks ?? 0;
    if (corks === 0) {
      drawPaperText(ctx, "No Corks left", 70, 57, { size: 22, ink: "ink", bold: true });
    } else {
      for (let i = 0; i < corks; i += 1) {
        drawArt(ctx, "prop/cork", 84 + i * 36, 57, 0.62);
      }
    }
    const holed = this.holes > 0;
    drawPaperText(ctx, holed ? `${plural(this.holes, "hole")}!` : "No holes", 70, 90, {
      size: 22,
      ink: holed && this.water < SAFETY_BAIL_ON ? "brick" : "ink",
      bold: holed,
    });
  }

  private drawRose(ctx: CanvasRenderingContext2D): void {
    const active = this.whistle;
    const keys = this.device === "keyboardMouse";
    for (const { whistle, x, y } of PETALS) {
      const on = whistle === active;
      const info = WHISTLES[whistle];
      drawPaperPanel(ctx, x, y - (on ? 3 : 0), PETAL_W, PETAL_H, {
        key: `petal-${whistle}`,
        fill: on ? "mustard" : "card",
      });
      drawArt(ctx, `icon/${info.icon}`, x + (keys ? 40 : 29), y + 18, 0.62);
      if (keys) {
        drawPaperText(ctx, info.key, x + 8, y + 19, { size: 24, ink: "ink", bold: true });
      }
    }
    if (!keys) {
      drawHint(ctx, [{ glyph: "DPAD" }], 89, 56, { size: 27, ink: "ink", align: "center" });
    }
    drawPaperPanel(ctx, 188, 20, 156, 72, {
      key: "rose-name",
      fill: active === "steady" ? "card" : "mustard",
    });
    const { name, effect } = WHISTLES[active];
    drawPaperText(ctx, name, 266, 42, {
      size: 25,
      ink: "ink",
      bold: true,
      align: "center",
      maxWidth: 142,
    });
    drawPaperText(ctx, effect, 266, 71, { size: 22, ink: "ink", align: "center", maxWidth: 142 });
  }

  private drawLeg(ctx: CanvasRenderingContext2D): void {
    const { state } = this;
    const node = state ? currentNode(state.run) : null;
    if (!state?.sailing || !node) {
      return;
    }
    drawPaperPanel(ctx, 0, 0, 380, 64, { key: "leg", fill: "card" });
    const where = node.kind === "harbour" ? regionSpec(state.run).harbour : NODE_NAMES[node.kind];
    drawArt(ctx, `icon/${node.kind}`, 30, 24, 0.7);
    drawPaperText(ctx, `${where} ahead`, 54, 25, {
      size: 24,
      ink: "ink",
      bold: true,
      maxWidth: 240,
    });
    drawPaperText(ctx, `${String(Math.ceil(state.sailing.remainingSec))} s`, 364, 25, {
      size: 28,
      ink: "ink",
      bold: true,
      align: "right",
    });
    ctx.fillStyle = INK.ink;
    ctx.fillRect(14, 42, 352, 14);
  }

  private drawRival(ctx: CanvasRenderingContext2D): void {
    const { state } = this;
    const duel = state?.duel;
    if (!state || !duel) {
      return;
    }
    const w = duel.isFinale ? FINALE_W : RIVAL_W;
    drawPaperPanel(ctx, 0, 0, w, 88, { key: "rival", fill: "card" });
    if (duel.isFinale) {
      this.drawFinale(ctx, state);
      return;
    }
    drawPaperText(ctx, RIVAL_NAMES[duel.rival], 16, 24, { size: 25, ink: "ink", bold: true });
    for (let i = 0; i < duel.danger; i += 1) {
      drawArt(ctx, "icon/thorn", 380 - i * 27, 23, 0.56);
    }
    drawBunting(ctx, 14, 44, this.flags);
  }

  private drawFinale(ctx: CanvasRenderingContext2D, state: GameState): void {
    const { duel, run } = state;
    if (!duel) {
      return;
    }
    const title = { size: 25, ink: "ink", bold: true } as const;
    const line = { size: 22, ink: "ink" } as const;
    if (run.finaleStage === 1) {
      drawPaperText(ctx, "The Tidying", 16, 24, title);
      drawPaperText(
        ctx,
        `Wrens out ${String(Math.min(WREN_KO_GOAL, duel.boardersKnockedOut))} of ${String(WREN_KO_GOAL)}`,
        16,
        62,
        line,
      );
      drawPaperText(
        ctx,
        `or hold ${String(Math.max(0, Math.ceil(WREN_HOLD_SEC - duel.stageSec)))} s`,
        FINALE_W - 16,
        62,
        { ...line, align: "right" },
      );
      return;
    }
    const stilts = run.finaleStage === 0;
    drawPaperText(ctx, stilts ? "The Stilts" : "The Pull", 16, 24, title);
    if (!stilts) {
      drawPaperText(ctx, "Meter", 16, 67, line);
      ctx.fillStyle = INK.ink;
      ctx.fillRect(FINALE_W - 206, 56, 194, 20);
    }
    const wide = FINALE_W - 32;
    duel.targets.forEach((target, index) => {
      const broken = target.hp <= 0;
      if (stilts) {
        const w = wide / 3 - 8;
        const x = 16 + index * (w + 12);
        ctx.fillStyle = INK.ink;
        ctx.fillRect(x, 50, w, 24);
        ctx.fillStyle = INK.coral;
        ctx.fillRect(x + 3, 53, (w - 6) * Math.max(0, target.hp / target.maxHp), 18);
        if (broken) {
          drawArt(ctx, "icon/tick", x + w / 2, 62, 0.6);
        }
      } else {
        drawArt(ctx, broken ? "icon/tick" : "icon/cross", 206 + index * 38, 24, 0.66);
      }
    });
    if (!stilts) {
      drawPaperText(ctx, "Pins", 142, 25, line);
    }
  }

  private drawMeter(ctx: CanvasRenderingContext2D, label: string): void {
    drawPaperPanel(ctx, 0, 0, 216, 52, { key: `meter-${label}`, fill: "card" });
    drawPaperText(ctx, label, 12, 19, { size: 22, ink: "ink", bold: true, maxWidth: 192 });
    ctx.fillStyle = INK.ink;
    ctx.fillRect(10, 32, 196, 13);
  }

  private drawPaws(ctx: CanvasRenderingContext2D): void {
    const unmet = this.state?.unmetJob ?? null;
    if (this.fleeing) {
      this.drawMeter(ctx, "Fleeing...");
    } else if (unmet !== null) {
      drawPaperPanel(ctx, 0, 0, 216, 52, { key: "paws", fill: "coral" });
      drawArt(ctx, "icon/noPaws", 25, 26, 0.72);
      drawPaperText(ctx, unmetText(unmet, this.isUnmetStarted), 47, 27, {
        size: 22,
        ink: "ink",
        bold: true,
        maxWidth: 162,
      });
    } else {
      this.drawMeter(ctx, this.gunReady ? "Gun: ready" : "Gun: loading");
    }
  }
}

function drawBunting(ctx: CanvasRenderingContext2D, x: number, y: number, up: number): void {
  const w = 34;
  ctx.strokeStyle = INK.ink;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(x - 4, y);
  ctx.lineTo(x + FLAGS * (w + 4), y);
  ctx.stroke();
  for (let i = 0; i < FLAGS; i += 1) {
    const left = x + i * (w + 3.6);
    ctx.beginPath();
    ctx.moveTo(left, y);
    ctx.lineTo(left + w, y);
    ctx.lineTo(left + w / 2, y + 34);
    ctx.closePath();
    if (i < up) {
      ctx.fillStyle = i % 2 === 0 ? INK.coral : INK.mustard;
      ctx.fill();
      ctx.stroke();
    }
  }
}

export const PROMPT_W = 324;

/**
 * Two plaques, each only as wide as its words, ending at `right`: one above the other, or side by
 * side where a second row would cover the ground.
 */
export function drawPromptRows(
  ctx: CanvasRenderingContext2D,
  pair: Readonly<PromptPair>,
  device: DeviceKind,
  fleeScrap: number,
  right = PROMPT_W,
  sideBySide = false,
): void {
  let edge = right;
  [pair.first, pair.second].forEach((prompt, index) => {
    if (prompt === "none") {
      return;
    }
    const tokens = playPromptTokens(prompt, device, fleeScrap);
    const style = { size: 24, ink: "ink", bold: true, maxWidth: PROMPT_W - 28 } as const;
    const w = Math.min(PROMPT_W, measureHint(ctx, tokens, style) + 28);
    const y = sideBySide ? 60 : index * 60;
    drawPaperPanel(ctx, edge - w, y, w, 52, { key: `prompt-${String(index)}`, fill: "cream" });
    drawHint(ctx, tokens, edge - w / 2, y + 26, { ...style, align: "center" });
    if (sideBySide) {
      edge -= w + 12;
    }
  });
}
