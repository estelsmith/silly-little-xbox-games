import {
  BACKPACK_TIERS,
  BATTERY_TIERS,
  DYNAMITE_COST,
  DYNAMITE_MAX,
  HEADLAMP_COST,
  JETPACK_TIERS,
  LAMP_COST,
  LAMP_MAX,
  SHOVEL_TIERS,
  type BackpackTier,
  type BatteryTier,
  type JetpackTier,
  type ShovelTier,
} from "./config.ts";
import type { SaveSummary } from "./saveData.ts";

export type ShopItemId =
  "sell" | "shovel" | "battery" | "backpack" | "jetpack" | "headlamp" | "dynamite" | "lamp";

export interface ShopItemView {
  readonly id: ShopItemId;
  readonly title: string;
  readonly subtitle: string;
  readonly priceLabel: string;
  readonly canAfford: boolean;
  readonly maxed: boolean;
}

export interface MainMenuOptionView {
  readonly id: "load" | "new" | "launcher";
  readonly label: string;
  readonly saveMeta: string;
}

export interface PauseOptionView {
  readonly id: "resume" | "save" | "menu";
  readonly label: string;
}

export interface VictoryOptionView {
  readonly id: "continue" | "restart" | "menu";
  readonly label: string;
}

export interface ShopViewInput {
  readonly cash: number;
  readonly backpackCount: number;
  readonly backpackValue: number;
  readonly shovelTierIdx: number;
  readonly batteryTierIdx: number;
  readonly backpackTierIdx: number;
  readonly jetpackTierIdx: number;
  readonly currentShovel: ShovelTier;
  readonly currentBattery: BatteryTier;
  readonly currentBackpack: BackpackTier;
  readonly currentJetpack: JetpackTier;
  readonly headlampOwned: boolean;
  readonly dynamite: number;
  readonly lamps: number;
}

export function buildMainMenuOptions(
  saveSummary: SaveSummary | null,
): readonly MainMenuOptionView[] {
  const options: MainMenuOptionView[] = [];
  if (saveSummary) {
    options.push({
      id: "load",
      label: "Load Game",
      saveMeta: `Depth ${saveSummary.depth.toFixed(1)}m · $${String(saveSummary.cash)} · ${saveSummary.shovelName}`,
    });
  }
  options.push({
    id: "new",
    label: "New Game",
    saveMeta: "",
  });
  options.push({
    id: "launcher",
    label: "Return to Launcher",
    saveMeta: "",
  });
  return options;
}

export function buildShopItems(view: ShopViewInput): readonly ShopItemView[] {
  const nextShovel = SHOVEL_TIERS[view.shovelTierIdx + 1];
  const nextBattery = BATTERY_TIERS[view.batteryTierIdx + 1];
  const nextBackpack = BACKPACK_TIERS[view.backpackTierIdx + 1];
  const nextJetpack = JETPACK_TIERS[view.jetpackTierIdx + 1];

  return [
    {
      id: "sell",
      title: "Sell Backpack Loot",
      subtitle:
        view.backpackCount > 0
          ? `${String(view.backpackCount)} item${view.backpackCount === 1 ? "" : "s"} ready to cash out`
          : "Dig up buried treasure first",
      priceLabel: view.backpackValue > 0 ? `+$${String(view.backpackValue)}` : "EMPTY",
      canAfford: view.backpackCount > 0,
      maxed: false,
    },
    {
      id: "shovel",
      title: nextShovel ? `Upgrade: ${nextShovel.name}` : `Tool: ${view.currentShovel.name}`,
      subtitle: nextShovel ? nextShovel.description : "Maximum dig tier unlocked",
      priceLabel: nextShovel ? `$${String(nextShovel.cost)}` : "MAX",
      canAfford: nextShovel ? view.cash >= nextShovel.cost : false,
      maxed: !nextShovel,
    },
    {
      id: "battery",
      title: nextBattery ? `Upgrade: ${nextBattery.name}` : `Battery: ${view.currentBattery.name}`,
      subtitle: nextBattery ? nextBattery.description : "Maximum battery unlocked",
      priceLabel: nextBattery ? `$${String(nextBattery.cost)}` : "MAX",
      canAfford: nextBattery ? view.cash >= nextBattery.cost : false,
      maxed: !nextBattery,
    },
    {
      id: "backpack",
      title: nextBackpack ? `Upgrade: ${nextBackpack.name}` : `Pack: ${view.currentBackpack.name}`,
      subtitle: nextBackpack ? nextBackpack.description : "Maximum backpack unlocked",
      priceLabel: nextBackpack ? `$${String(nextBackpack.cost)}` : "MAX",
      canAfford: nextBackpack ? view.cash >= nextBackpack.cost : false,
      maxed: !nextBackpack,
    },
    {
      id: "jetpack",
      title: nextJetpack ? `Upgrade: ${nextJetpack.name}` : `Jetpack: ${view.currentJetpack.name}`,
      subtitle: nextJetpack ? nextJetpack.description : "Maximum jetpack unlocked",
      priceLabel: nextJetpack ? `$${String(nextJetpack.cost)}` : "MAX",
      canAfford: nextJetpack ? view.cash >= nextJetpack.cost : false,
      maxed: !nextJetpack,
    },
    {
      id: "headlamp",
      title: view.headlampOwned ? "LED Headlamp" : "Buy: LED Headlamp",
      subtitle: view.headlampOwned
        ? "Hands-free tunnel beam unlocked"
        : "Hands-free beam for dark shafts",
      priceLabel: view.headlampOwned ? "OWNED" : `$${String(HEADLAMP_COST)}`,
      canAfford: !view.headlampOwned && view.cash >= HEADLAMP_COST,
      maxed: view.headlampOwned,
    },
    {
      id: "dynamite",
      title: `Buy Dynamite (${String(view.dynamite)}/${String(DYNAMITE_MAX)})`,
      subtitle: "Blasts through any hardness",
      priceLabel: view.dynamite >= DYNAMITE_MAX ? "FULL" : `$${String(DYNAMITE_COST)}`,
      canAfford: view.dynamite < DYNAMITE_MAX && view.cash >= DYNAMITE_COST,
      maxed: view.dynamite >= DYNAMITE_MAX,
    },
    {
      id: "lamp",
      title: `Buy Glow Lamp (${String(view.lamps)}/${String(LAMP_MAX)})`,
      subtitle: "Lights up dark underground shafts",
      priceLabel: view.lamps >= LAMP_MAX ? "FULL" : `$${String(LAMP_COST)}`,
      canAfford: view.lamps < LAMP_MAX && view.cash >= LAMP_COST,
      maxed: view.lamps >= LAMP_MAX,
    },
  ];
}

export function buildPauseOptions(): readonly PauseOptionView[] {
  return [
    { id: "resume", label: "Resume" },
    { id: "save", label: "Save Game" },
    { id: "menu", label: "Main Menu" },
  ];
}

export function buildVictoryOptions(): readonly VictoryOptionView[] {
  return [
    { id: "continue", label: "Keep Digging" },
    { id: "restart", label: "Start Fresh Yard" },
    { id: "menu", label: "Main Menu" },
  ];
}
