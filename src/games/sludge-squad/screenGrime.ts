/** Half the logical HUD size: soft blood and tar upscale cleanly and cost under 1 MB each. */
const GRIME_W = 640;
const GRIME_H = 360;

export type ScreenGrimeKind = "blood" | "tar";

interface GrimePalette {
  /** Superellipse edge distance where the thin film starts and where it becomes solid. */
  readonly filmStart: number;
  readonly solidStart: number;
  readonly filmAlpha: number;
  readonly solidAlpha: number;
  readonly dark: readonly [number, number, number];
  readonly wet: readonly [number, number, number];
  readonly drops: number;
  readonly drips: number;
}

const PALETTES: Readonly<Record<ScreenGrimeKind, GrimePalette>> = {
  blood: {
    filmStart: 0.6,
    solidStart: 1.04,
    filmAlpha: 0.62,
    solidAlpha: 0.94,
    dark: [38, 2, 4],
    wet: [142, 10, 14],
    drops: 150,
    drips: 16,
  },
  tar: {
    filmStart: 0.66,
    solidStart: 0.98,
    filmAlpha: 0.72,
    solidAlpha: 0.97,
    dark: [6, 7, 9],
    wet: [44, 34, 32],
    drops: 70,
    drips: 34,
  },
};

function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function smoothstep(lo: number, hi: number, v: number): number {
  const t = Math.max(0, Math.min(1, (v - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
}

/** Tileless value noise on a small random lattice. */
function createNoise(rng: () => number): (x: number, y: number) => number {
  const size = 64;
  const lattice = new Float32Array(size * size);
  for (let i = 0; i < lattice.length; i += 1) {
    lattice[i] = rng();
  }
  const at = (x: number, y: number): number => lattice[(y & 63) * size + (x & 63)] ?? 0;
  return (x, y) => {
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const fx = smoothstep(0, 1, x - x0);
    const fy = smoothstep(0, 1, y - y0);
    const top = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * fx;
    const low = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * fx;
    return top + (low - top) * fy;
  };
}

function paintFilm(
  ctx: CanvasRenderingContext2D,
  palette: GrimePalette,
  noise: (x: number, y: number) => number,
): void {
  const image = ctx.createImageData(GRIME_W, GRIME_H);
  const px = image.data;
  const { dark, wet } = palette;
  for (let y = 0; y < GRIME_H; y += 1) {
    const ny = Math.abs((2 * y) / GRIME_H - 1);
    for (let x = 0; x < GRIME_W; x += 1) {
      const nx = Math.abs((2 * x) / GRIME_W - 1);
      const edge = Math.pow(Math.pow(nx, 3.2) + Math.pow(ny, 3.2), 1 / 3.2);
      if (edge < palette.filmStart - 0.24) {
        continue;
      }
      const coarse = noise(x / 46, y / 38);
      const mid = noise(x / 15 + 17, y / 12 + 5);
      const fine = noise(x / 4.5 + 31, y / 4.5 + 11);
      const v = edge + (coarse - 0.5) * 0.36 + (mid - 0.5) * 0.2 + (fine - 0.5) * 0.06;
      const film = smoothstep(palette.filmStart, palette.solidStart + 0.1, v);
      const solid = smoothstep(palette.solidStart, palette.solidStart + 0.06, v);
      const alpha =
        film * palette.filmAlpha + solid * (palette.solidAlpha - film * palette.filmAlpha);
      if (alpha <= 0.004) {
        continue;
      }
      // Wet blood is bright where it is thin and nearly black where it has pooled.
      const pooled = Math.min(1, solid * (0.35 + mid * 0.75) + film * 0.25);
      const o = (y * GRIME_W + x) * 4;
      px[o] = wet[0] + (dark[0] - wet[0]) * pooled;
      px[o + 1] = wet[1] + (dark[1] - wet[1]) * pooled;
      px[o + 2] = wet[2] + (dark[2] - wet[2]) * pooled;
      px[o + 3] = alpha * 255;
    }
  }
  ctx.putImageData(image, 0, 0);
}

function paintDrops(ctx: CanvasRenderingContext2D, palette: GrimePalette, rng: () => number): void {
  const rgb = (c: readonly [number, number, number], a: number): string =>
    `rgba(${String(c[0])}, ${String(c[1])}, ${String(c[2])}, ${a.toFixed(2)})`;
  for (let i = 0; i < palette.drops; i += 1) {
    // Rejection-free edge bias: pick an angle, then a radius that thins out toward the centre.
    const angle = rng() * Math.PI * 2;
    const reach = 1.02 - Math.pow(rng(), 1.7) * 0.4;
    const x = GRIME_W * (0.5 + Math.cos(angle) * 0.56 * reach);
    const y = GRIME_H * (0.5 + Math.sin(angle) * 0.58 * reach);
    const size = 0.6 + Math.pow(rng(), 4) * 6;
    const stretch = 1 + rng() * 1.6;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle + (rng() - 0.5) * 0.7);
    const grad = ctx.createRadialGradient(0, 0, size * 0.2, 0, 0, size);
    grad.addColorStop(0, rgb(palette.wet, 0.6));
    grad.addColorStop(0.75, rgb(palette.dark, 0.82));
    grad.addColorStop(1, rgb(palette.dark, 0));
    ctx.scale(stretch, 1);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, size, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  for (let i = 0; i < palette.drips; i += 1) {
    const side = rng() < 0.5 ? 0 : 1;
    const x = side * GRIME_W + (side === 0 ? 1 : -1) * Math.pow(rng(), 1.6) * GRIME_W * 0.36;
    const top = rng() * 14 - 6;
    const len = 26 + rng() * 74;
    const w = 1 + rng() * 2.4;
    const grad = ctx.createLinearGradient(0, top, 0, top + len);
    grad.addColorStop(0, rgb(palette.dark, 0));
    grad.addColorStop(0.35, rgb(palette.dark, 0.72));
    grad.addColorStop(1, rgb(palette.wet, 0.8));
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(x - w * 0.45, top);
    ctx.lineTo(x + w * 0.45, top);
    ctx.lineTo(x + w * 0.5, top + len - w);
    ctx.arc(x, top + len - w, w, 0, Math.PI);
    ctx.closePath();
    ctx.fill();
  }
}

/**
 * Paints a screen-edge blood or tar bitmap once. The HUD then only changes the element's opacity and
 * mirroring, both of which the compositor applies without repainting.
 */
export function createScreenGrimeCanvas(doc: Document, kind: ScreenGrimeKind): HTMLCanvasElement {
  const canvas = doc.createElement("canvas");
  canvas.width = GRIME_W;
  canvas.height = GRIME_H;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const palette = PALETTES[kind];
    const rng = createRng(kind === "blood" ? 71993 : 40127);
    paintFilm(ctx, palette, createNoise(rng));
    paintDrops(ctx, palette, rng);
  }
  return canvas;
}
