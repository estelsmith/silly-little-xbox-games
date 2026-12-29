#!/usr/bin/env python3
"""Prepare seamless AI PBR ground textures, Sobel tangent-space normal maps,
360-degree equirectangular sky domes, and alpha-cutout Douglas fir foliage cards
for Sludge Squad (src/games/sludge-squad/).

Run with the project's Pillow/NumPy/SciPy Python environment, e.g.:
  .cache/3d-tools/hunyuan3d-mlx/.venv/bin/python3 \
      assets-src/sludge-squad/scripts/prepare_env_textures.py
"""

from __future__ import annotations

import argparse
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter


REPO_ROOT = Path(__file__).resolve().parents[3]
DEFAULT_CONCEPTS_DIR = REPO_ROOT / ".cache" / "3d-tools" / "sludge-squad-concepts"
DEFAULT_OUT_DIR = REPO_ROOT / "assets-src" / "sludge-squad"

TILE_SIZE = 512
SKY_SIZE = (1024, 512)
FOLIAGE_SIZE = 512


def smoothstep(x: np.ndarray, lo: float, hi: float) -> np.ndarray:
    t = np.clip((x - lo) / max(hi - lo, 1e-6), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def make_tile_seamless(
    arr: np.ndarray,
    blend_lo: float = 0.08,
    blend_hi: float = 0.36,
) -> np.ndarray:
    """Two-pass 1D toroidal half-shift seamless wrap with contrast preservation.

    Pass 1 eliminates horizontal boundary seams; Pass 2 eliminates vertical seams
    while preserving horizontal periodicity on every row.
    """
    h, w = arr.shape[:2]

    def _blend_axis(img: np.ndarray, axis: int) -> np.ndarray:
        n = img.shape[axis]
        rolled = np.roll(img, n // 2, axis=axis)
        coords = np.arange(n, dtype=np.float32)
        dist = np.minimum(coords, (n - 1) - coords) / (n * 0.5)
        w_orig = smoothstep(dist, blend_lo, blend_hi)
        if axis == 1:
            weight = w_orig[None, :, None]
        else:
            weight = w_orig[:, None, None]

        # Contrast-preserving blend prevents slight mid-transition blur
        blended = img * weight + rolled * (1.0 - weight)
        norm = np.sqrt(np.maximum(weight * weight + (1.0 - weight) ** 2, 0.5))
        local_mean = 0.5 * (
            gaussian_filter(img, sigma=(6.0, 6.0, 0.0), mode="wrap")
            + gaussian_filter(rolled, sigma=(6.0, 6.0, 0.0), mode="wrap")
        )
        # Gentle 0.55 variance recovery keeps crisp grit without exaggerating contrast
        recovered = local_mean + (blended - local_mean) * (1.0 + 0.55 * (1.0 / norm - 1.0))
        return np.clip(recovered, 0.0, 255.0)

    horiz = _blend_axis(arr.astype(np.float32), axis=1)
    both = _blend_axis(horiz, axis=0)
    return np.clip(np.rint(both), 0, 255).astype(np.uint8)


def build_sobel_normal_map(albedo_rgb: np.ndarray, strength: float) -> np.ndarray:
    """Derive a periodic tangent-space normal map from an albedo's luminance height.

    Combines fine 3x3 Sobel gradients (pebbles, aggregate, micro-cracks) with
    medium-scale smoothed gradients (mud ruts, asphalt fissures, slab joints).
    """
    rgb = albedo_rgb.astype(np.float32) / 255.0
    luma = 0.2126 * rgb[:, :, 0] + 0.7152 * rgb[:, :, 1] + 0.0722 * rgb[:, :, 2]

    # Normalize contrast gently so height relief is consistent across dark/light surfaces
    p_lo, p_hi = np.percentile(luma, [2.0, 98.0])
    height_fine = np.clip((luma - p_lo) / max(float(p_hi - p_lo), 1e-4), 0.0, 1.0)
    height_med = gaussian_filter(height_fine, sigma=1.6, mode="wrap")

    def _periodic_sobel(h_field: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        tl = np.roll(np.roll(h_field, 1, axis=0), 1, axis=1)
        tc = np.roll(h_field, 1, axis=0)
        tr = np.roll(np.roll(h_field, 1, axis=0), -1, axis=1)
        ml = np.roll(h_field, 1, axis=1)
        mr = np.roll(h_field, -1, axis=1)
        bl = np.roll(np.roll(h_field, -1, axis=0), 1, axis=1)
        bc = np.roll(h_field, -1, axis=0)
        br = np.roll(np.roll(h_field, -1, axis=0), -1, axis=1)

        gx = (tr + 2.0 * mr + br) - (tl + 2.0 * ml + bl)
        gy = (bl + 2.0 * bc + br) - (tl + 2.0 * tc + tr)
        return gx * 0.25, gy * 0.25

    dx_f, dy_f = _periodic_sobel(height_fine)
    dx_m, dy_m = _periodic_sobel(height_med)

    dx = (dx_f * 0.62 + dx_m * 0.38) * strength
    dy = (dy_f * 0.62 + dy_m * 0.38) * strength

    inv_len = 1.0 / np.sqrt(dx * dx + dy * dy + 1.0)
    nx = -dx * inv_len
    ny = -dy * inv_len
    nz = inv_len

    out = np.empty((albedo_rgb.shape[0], albedo_rgb.shape[1], 3), dtype=np.uint8)
    out[:, :, 0] = np.clip(np.rint(nx * 127.5 + 128.0), 0, 255).astype(np.uint8)
    out[:, :, 1] = np.clip(np.rint(ny * 127.5 + 128.0), 0, 255).astype(np.uint8)
    out[:, :, 2] = np.clip(np.rint(nz * 127.5 + 128.0), 0, 255).astype(np.uint8)
    return out


def make_sky_equirectangular_seamless(
    img: Image.Image,
    target_size: tuple[int, int] = SKY_SIZE,
    seam_fraction: float = 0.08,
) -> Image.Image:
    """Resize a sky panorama to exact 2:1 (1024x512) and stitch an 8% horizontal
    overlap wrap-blend so u=0 and u=1 join with zero visible vertical seam."""
    w, h = target_size
    border = max(8, int(round(w * seam_fraction)))
    resized = img.convert("RGB").resize((w + border, h), Image.Resampling.LANCZOS)
    src = np.asarray(resized, dtype=np.float32)

    out = src[:, :w, :].copy()
    # Cosine ramp: at x=0 weight=0 -> uses src[:, w] (adjacent to src[:, w-1]);
    # at x=border-1 weight=1 -> uses src[:, border-1] (adjacent to src[:, border]).
    t = 0.5 - 0.5 * np.cos(np.pi * (np.arange(border, dtype=np.float32) + 0.5) / border)
    weight = t[None, :, None]
    out[:, :border, :] = src[:, :border, :] * weight + src[:, w : w + border, :] * (1.0 - weight)

    return Image.fromarray(np.clip(np.rint(out), 0, 255).astype(np.uint8), mode="RGB")


def dilate_rgb_bleed(rgb: np.ndarray, valid_mask: np.ndarray, iterations: int = 24) -> np.ndarray:
    """Propagate foreground needle/cone RGB outward into transparent pixels so
    GPU bilinear/mipmap filtering never bleeds white halos onto foliage edges."""
    out = rgb.copy()
    filled = valid_mask.copy()

    shifts = [
        (-1, 0),
        (1, 0),
        (0, -1),
        (0, 1),
        (-1, -1),
        (-1, 1),
        (1, -1),
        (1, 1),
    ]
    for _ in range(iterations):
        if np.all(filled):
            break
        acc = np.zeros_like(out, dtype=np.float32)
        cnt = np.zeros(filled.shape, dtype=np.float32)
        for dy, dx in shifts:
            f_s = np.roll(np.roll(filled, dy, axis=0), dx, axis=1)
            # Prevent wrap-around bleeding across card borders
            if dy > 0:
                f_s[:dy, :] = False
            elif dy < 0:
                f_s[dy:, :] = False
            if dx > 0:
                f_s[:, :dx] = False
            elif dx < 0:
                f_s[:, dx:] = False
            rgb_s = np.roll(np.roll(out, dy, axis=0), dx, axis=1)
            m = f_s.astype(np.float32)
            acc += rgb_s * m[:, :, None]
            cnt += m
        update = (~filled) & (cnt > 0)
        if not np.any(update):
            break
        out[update] = acc[update] / cnt[update, None]
        filled[update] = True

    return out


def prepare_douglas_fir_card(src_path: Path, target_size: int = FOLIAGE_SIZE) -> Image.Image:
    """Remove studio white backdrop, despill white fringes from Douglas fir needles,
    fill transparent pixels with foliage RGB bleed, and downsample cleanly to 512x512 RGBA."""
    img = Image.open(src_path).convert("RGB")
    arr = np.asarray(img, dtype=np.float32) / 255.0

    r = arr[:, :, 0]
    g = arr[:, :, 1]
    b = arr[:, :, 2]
    luma = 0.2126 * r + 0.7152 * g + 0.0722 * b
    c_max = np.maximum(np.maximum(r, g), b)
    c_min = np.minimum(np.minimum(r, g), b)
    chroma = c_max - c_min

    # White studio background & soft neutral drop shadows between needles have high
    # luminance and near-zero chroma; pine needles/bark/cones are either dark or
    # carry green/warm-brown chroma (R or G distinctly above B).
    whiteness = np.clip(luma - chroma * 2.2, 0.0, 1.0)
    alpha = 1.0 - smoothstep(whiteness, 0.62, 0.78)
    # Suppress residual soft gray studio shadow veil inside needle gaps (neutral + bright)
    neutral_shadow = smoothstep(luma, 0.68, 0.84) * (1.0 - smoothstep(chroma, 0.035, 0.095))
    alpha = np.clip(alpha * (1.0 - neutral_shadow), 0.0, 1.0)
    # Clean near-zero background speckles while keeping crisp anti-aliased needle tips
    alpha = np.where(alpha < 0.06, 0.0, np.where(alpha > 0.95, 1.0, alpha))

    # Un-premultiply white backdrop contamination on fringe pixels:
    # C_obs = alpha * C_fg + (1 - alpha) * 1.0 => C_fg = (C_obs - (1 - alpha)) / alpha
    safe_alpha = np.maximum(alpha, 0.28)
    fg = (arr - (1.0 - alpha[:, :, None])) / safe_alpha[:, :, None]
    fg = np.clip(fg, 0.0, 1.0)

    # Extra green-edge despill: pull desaturated bright fringe pixels toward deep PNW pine green
    is_fringe = (alpha > 0.0) & (alpha < 0.92)
    fg_luma = 0.2126 * fg[:, :, 0] + 0.7152 * fg[:, :, 1] + 0.0722 * fg[:, :, 2]
    fg_chroma = np.max(fg, axis=2) - np.min(fg, axis=2)
    white_spill = np.clip((fg_luma - 0.34) * (1.0 - fg_chroma * 3.0), 0.0, 1.0) * is_fringe
    pine_target = np.array([0.16, 0.27, 0.14], dtype=np.float32)
    fg = fg * (1.0 - white_spill[:, :, None] * 0.72) + pine_target * (white_spill[:, :, None] * 0.72)

    # Dilate solid foliage color into transparent pixels BEFORE and AFTER downsampling
    fg_bleed = dilate_rgb_bleed(fg, alpha >= 0.45, iterations=20)

    # Downsample RGB (premultiplied) + alpha separately for halo-free 512x512 Lanczos resize
    premult = np.clip(fg_bleed * alpha[:, :, None], 0.0, 1.0)
    premult_img = Image.fromarray(np.clip(np.rint(premult * 255.0), 0, 255).astype(np.uint8), "RGB")
    alpha_img = Image.fromarray(np.clip(np.rint(alpha * 255.0), 0, 255).astype(np.uint8), "L")

    premult_512 = (
        np.asarray(
            premult_img.resize((target_size, target_size), Image.Resampling.LANCZOS),
            dtype=np.float32,
        )
        / 255.0
    )
    alpha_512 = (
        np.asarray(
            alpha_img.resize((target_size, target_size), Image.Resampling.LANCZOS),
            dtype=np.float32,
        )
        / 255.0
    )

    # Un-premultiply at 512x512 and run final RGB edge bleed for clean mipmaps
    rgb_512 = np.zeros_like(premult_512)
    nonzero = alpha_512 > 0.02
    rgb_512[nonzero] = np.clip(premult_512[nonzero] / alpha_512[nonzero, None], 0.0, 1.0)
    rgb_512 = dilate_rgb_bleed(rgb_512, alpha_512 >= 0.25, iterations=24)

    # Zero tiny residual alpha noise (< 2%)
    alpha_512 = np.where(alpha_512 < 0.02, 0.0, alpha_512)

    rgba_512 = np.empty((target_size, target_size, 4), dtype=np.uint8)
    rgba_512[:, :, :3] = np.clip(np.rint(rgb_512 * 255.0), 0, 255).astype(np.uint8)
    rgba_512[:, :, 3] = np.clip(np.rint(alpha_512 * 255.0), 0, 255).astype(np.uint8)
    return Image.fromarray(rgba_512, mode="RGBA")


def print_seam_report(name: str, arr: np.ndarray) -> None:
    f = arr[:, :, :3].astype(np.float32)
    h_seam = float(np.mean(np.abs(f[:, 0] - f[:, -1])))
    v_seam = float(np.mean(np.abs(f[0, :] - f[-1, :])))
    print(f"  {name:32s} {arr.shape[1]}x{arr.shape[0]}  h_seam={h_seam:4.2f}  v_seam={v_seam:4.2f}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--concepts-dir", type=Path, default=DEFAULT_CONCEPTS_DIR)
    parser.add_argument("--out-dir", type=Path, default=DEFAULT_OUT_DIR)
    args = parser.parse_args()

    concepts_dir: Path = args.concepts_dir
    out_dir: Path = args.out_dir
    out_dir.mkdir(parents=True, exist_ok=True)

    print(f"Preparing Sludge Squad AI PBR environment textures from {concepts_dir} -> {out_dir}")

    # 1. Ground PBR pairs (512x512 seamless albedo + periodic Sobel tangent-space normal)
    ground_specs = [
        ("tex-mud-ruts.jpg", "ground-mud", 0.08, 0.36, 3.6),
        ("tex-asphalt-pnw.jpg", "ground-asphalt", 0.08, 0.36, 4.0),
        # Concrete expansion joints sit cleanly at 1/4 and 3/4 (periodic at half-tile),
        # so tighter blend window preserves razor-sharp joints with zero ghosting.
        ("tex-concrete-tarmac.jpg", "ground-concrete", 0.05, 0.22, 3.8),
    ]

    for src_name, out_prefix, b_lo, b_hi, normal_strength in ground_specs:
        src_img = Image.open(concepts_dir / src_name).convert("RGB")
        seamless_full = make_tile_seamless(np.asarray(src_img), blend_lo=b_lo, blend_hi=b_hi)
        albedo_img = Image.fromarray(seamless_full, mode="RGB").resize(
            (TILE_SIZE, TILE_SIZE), Image.Resampling.LANCZOS
        )
        albedo_arr = np.asarray(albedo_img)
        normal_arr = build_sobel_normal_map(albedo_arr, strength=normal_strength)

        albedo_path = out_dir / f"{out_prefix}-albedo.raw.png"
        normal_path = out_dir / f"{out_prefix}-normal.raw.png"
        albedo_img.save(albedo_path, format="PNG", optimize=True)
        Image.fromarray(normal_arr, mode="RGB").save(normal_path, format="PNG", optimize=True)

        print_seam_report(albedo_path.name, albedo_arr)
        print_seam_report(normal_path.name, normal_arr)

    # 2. Four 360-degree equirectangular sky domes (1024x512, 8% horizontal overlap stitch)
    sky_specs = [
        ("sky-daylight-pnw.jpg", "sky-daylight-pnw.raw.png"),
        ("sky-motel-sunrise.jpg", "sky-motel-sunrise.raw.png"),
        ("sky-swamp-twilight.jpg", "sky-swamp-twilight.raw.png"),
        ("sky-hub-sunset.jpg", "sky-hub-sunset.raw.png"),
    ]

    for src_name, out_name in sky_specs:
        sky_img = make_sky_equirectangular_seamless(
            Image.open(concepts_dir / src_name),
            target_size=SKY_SIZE,
            seam_fraction=0.08,
        )
        out_path = out_dir / out_name
        sky_img.save(out_path, format="PNG", optimize=True)
        print_seam_report(out_name, np.asarray(sky_img))

    # 3. Alpha-cutout Douglas fir bough card (512x512 RGBA PNG, despilled + RGB edge bleed)
    fir_img = prepare_douglas_fir_card(
        concepts_dir / "foliage-douglas-fir.jpg", target_size=FOLIAGE_SIZE
    )
    fir_path = out_dir / "foliage-douglas-fir.raw.png"
    fir_img.save(fir_path, format="PNG", optimize=True)
    fir_arr = np.asarray(fir_img)
    opaque_pct = float(np.mean(fir_arr[:, :, 3] >= 128) * 100.0)
    transp_pct = float(np.mean(fir_arr[:, :, 3] < 16) * 100.0)
    print(
        f"  {fir_path.name:32s} {fir_arr.shape[1]}x{fir_arr.shape[0]} RGBA  "
        f"opaque={opaque_pct:.1f}%  transparent={transp_pct:.1f}%"
    )


if __name__ == "__main__":
    main()
