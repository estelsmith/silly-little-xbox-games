export const INK = {
  ink: "#14272E",
  cream: "#F6EAD0",
  card: "#E9D6B0",
  dusk: "#1F4A54",
  teal: "#2F7C80",
  foam: "#A9D3C6",
  coral: "#E8674F",
  brick: "#A83C35",
  mustard: "#E3A92F",
  straw: "#F3D27A",
  plum: "#5A3A55",
  moss: "#6E8B4A",
} as const;

export type InkName = keyof typeof INK;

/** Ink at 28%: the one shadow colour, always hard-edged. */
export const SHADOW = "rgba(20, 39, 46, 0.28)";

interface PlateSlip {
  readonly x: number;
  readonly y: number;
}

const NO_SLIP: PlateSlip = { x: 0, y: 0 };
const SLIPS: Partial<Record<InkName, PlateSlip>> = {
  coral: { x: 1.4, y: -0.8 },
  mustard: { x: -1.4, y: 0.8 },
  teal: { x: 0.8, y: 1.4 },
};

/** How far each colour plate missed the key plate. Global, so the whole world is one pull. */
export function plateSlip(ink: Plate): PlateSlip {
  return SLIPS[ink as InkName] ?? NO_SLIP;
}

/** An ink, or an overprint made by `overprint`. */
export type Plate = InkName | `#${string}`;

export function plateColor(plate: Plate): string {
  return plate in INK ? INK[plate as InkName] : plate;
}

/** One ink rolled thinly over another; used only for distance in the backdrops. */
export function overprint(base: InkName, over: InkName, amount: number): `#${string}` {
  const channel = (at: number): string => {
    const a = parseInt(INK[base].slice(at, at + 2), 16);
    const b = parseInt(INK[over].slice(at, at + 2), 16);
    return Math.round(a + (b - a) * amount)
      .toString(16)
      .padStart(2, "0");
  };
  return `#${channel(1)}${channel(3)}${channel(5)}`;
}
