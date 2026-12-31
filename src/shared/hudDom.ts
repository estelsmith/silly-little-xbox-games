/** Small DOM pieces every 3D game's HUD needs. Layout, colours and CSS stay in each game. */

/** HUDs are laid out once at this size and scaled to the screen. */
export const HUD_WIDTH = 1280;
export const HUD_HEIGHT = 720;
/** Below this the text is unreadable, so a tiny window crops the HUD instead. */
const MIN_HUD_SCALE = 0.25;
const SVG_NAMESPACE = "http://www.w3.org/2000/svg";

/** The part of the shared input that says which device the player is holding. */
export interface ActiveDeviceReader {
  getLastActiveBinding?(): { readonly kind: string } | null | undefined;
  getSnapshot(): { readonly gamepadConnected: boolean };
}

/**
 * Which buttons on-screen prompts should show: those of the device used last, or before any input,
 * an Xbox controller if one is connected.
 */
export function getActiveInputMode(input: ActiveDeviceReader): "xbox" | "keyboard-mouse" {
  const binding = input.getLastActiveBinding?.();
  const usesGamepad = binding ? binding.kind === "gamepad" : input.getSnapshot().gamepadConnected;
  return usesGamepad ? "xbox" : "keyboard-mouse";
}

/** Creates an SVG element, or a plain `span` in a test document that has no SVG support. */
export function createSvgElement(doc: Document, tag: string): SVGElement | HTMLElement {
  if (typeof doc.createElementNS === "function") {
    return doc.createElementNS(SVG_NAMESPACE, tag);
  }
  return doc.createElement("span");
}

export type KeycapFactory = (doc: Document, label: string, inline?: boolean) => HTMLSpanElement;

/**
 * Makes a game's keyboard keycaps, styled by its own CSS class. Inline ones, for use inside a
 * sentence, get the extra class `inline`.
 */
export function createKeycapFactory(className: string): KeycapFactory {
  return (doc, label, inline = false) => {
    const keycap = doc.createElement("span");
    keycap.className = inline ? `${className} inline` : className;
    keycap.textContent = label;
    return keycap;
  };
}

/** Centres a `HUD_WIDTH`×`HUD_HEIGHT` HUD root and scales it to fit the game's canvas. */
export function fitHudToCanvas(root: HTMLElement, width: number, height: number): void {
  const scale = Math.max(MIN_HUD_SCALE, Math.min(width / HUD_WIDTH, height / HUD_HEIGHT));
  root.style.transform = `translate(-50%, -50%) scale(${String(scale)})`;
}

/** Formats seconds as `MM:SS`, rounding down. Negative times show as `00:00`. */
export function formatClock(elapsedSec: number): string {
  const total = Math.max(0, Math.floor(elapsedSec));
  const minutes = String(Math.floor(total / 60)).padStart(2, "0");
  return `${minutes}:${String(total % 60).padStart(2, "0")}`;
}
