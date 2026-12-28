"""Procedural PBR texture engine & sculpting helpers for Hellbreaker 3D assets.

Pure Python stdlib + Blender (`bpy`, `bmesh`, `mathutils`) — zero external dependencies.

Public Frozen API:
  - PRESET_NAMES: 8 canonical dark-medieval DOOM: The Dark Ages PBR presets
  - apply_box_uvs(target, scale=1.0) -> None  (accepts BMesh OR mesh Object)
  - new_sculpted_object(bpy, name, bm, materials, *, smooth=True, uv_scale=1.0,
                        pivot_local=(0.0, 0.0, 0.0), parent=None, subsurf_levels=0) -> Object
  - make_pbr_material(bpy, name, preset, *, tint_hex=None, emission_hex=None,
                      emission_strength=0.0, tex_size=128, seed=1,
                      normal_strength=None, metallic=None, roughness_scale=1.0) -> Material

All generated textures are seamlessly tileable, deterministic from `(preset, seed, tex_size)`,
cached inside `bpy.data.images` to avoid duplicate payloads, packed via `img.pack()`, and wired
to glTF 2.0-compliant Principled BSDF inputs (including `ShaderNodeNormalMap`).
"""

from __future__ import annotations

import math
from typing import Any

import bmesh
from mathutils import Vector

PRESET_NAMES: tuple[str, ...] = (
    "weathered_olive_armor",
    "hammered_dark_iron",
    "aged_bronze_filigree",
    "scarred_demon_skin",
    "cracked_obsidian_lava",
    "gothic_stone",
    "glowing_plasma_acid",
    "oiled_walnut_leather",
)

PRESET_ALIASES: dict[str, str] = {
    "olive_praetor_armor": "weathered_olive_armor",
    "brushed_gunmetal": "hammered_dark_iron",
    "scarred_demon_flesh": "scarred_demon_skin",
    "obsidian_molten_carapace": "cracked_obsidian_lava",
    "weathered_gothic_stone": "gothic_stone",
    "dark_fur_leather": "oiled_walnut_leather",
}


def clamp01(v: float) -> float:
    if v < 0.0:
        return 0.0
    if v > 1.0:
        return 1.0
    return v


def lerp(a: float, b: float, t: float) -> float:
    return a + (b - a) * t


def smoothstep(edge0: float, edge1: float, x: float) -> float:
    if edge1 == edge0:
        return 0.0
    t = clamp01((x - edge0) / (edge1 - edge0))
    return t * t * (3.0 - 2.0 * t)


def srgb_to_linear(c: float) -> float:
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_to_rgb(hex_str: str) -> tuple[float, float, float]:
    h = hex_str.strip().lstrip("#")
    if len(h) != 6:
        raise ValueError(f"Expected 6-digit hex color, got {hex_str!r}")
    return (
        int(h[0:2], 16) / 255.0,
        int(h[2:4], 16) / 255.0,
        int(h[4:6], 16) / 255.0,
    )


def hex_to_linear(hex_str: str) -> tuple[float, float, float]:
    r, g, b = hex_to_rgb(hex_str)
    return (srgb_to_linear(r), srgb_to_linear(g), srgb_to_linear(b))


def _hash_u32(x: int, y: int, seed: int) -> int:
    n = (x * 374761393 + y * 668265263 + seed * 1442695041) & 0xFFFFFFFF
    n = ((n ^ (n >> 13)) * 1274126177) & 0xFFFFFFFF
    return (n ^ (n >> 16)) & 0xFFFFFFFF


def _hash01(x: int, y: int, seed: int) -> float:
    return _hash_u32(x, y, seed) / 4294967295.0


def _tile_value_noise(size: int, freq_x: int, freq_y: int, seed: int) -> list[float]:
    """Generate a seamlessly tileable 2D smooth value-noise field of size x size."""
    fx = max(1, freq_x)
    fy = max(1, freq_y)
    grid = [[_hash01(gx, gy, seed) for gx in range(fx)] for gy in range(fy)]

    # Precompute x interpolation indices and weights
    xs: list[tuple[int, int, float]] = []
    inv_size = 1.0 / size
    for px in range(size):
        u = px * inv_size * fx
        ix = int(u)
        frac = u - ix
        wx = frac * frac * (3.0 - 2.0 * frac)
        xs.append((ix % fx, (ix + 1) % fx, wx))

    out = [0.0] * (size * size)
    for py in range(size):
        v = py * inv_size * fy
        iy = int(v)
        frac = v - iy
        wy = frac * frac * (3.0 - 2.0 * frac)
        row0 = grid[iy % fy]
        row1 = grid[(iy + 1) % fy]
        base = py * size
        for px in range(size):
            x0, x1, wx = xs[px]
            top = row0[x0] + (row0[x1] - row0[x0]) * wx
            bot = row1[x0] + (row1[x1] - row1[x0]) * wx
            out[base + px] = top + (bot - top) * wy
    return out


def _tile_fbm(
    size: int,
    base_fx: int,
    base_fy: int,
    octaves: int,
    seed: int,
    persistence: float = 0.5,
) -> list[float]:
    """Generate seamlessly tileable multi-octave FBM noise normalized to [0, 1]."""
    total = [0.0] * (size * size)
    amp = 1.0
    amp_sum = 0.0
    max_freq = max(4, size // 2)
    fx = min(max(1, base_fx), max_freq)
    fy = min(max(1, base_fy), max_freq)
    for o in range(octaves):
        layer = _tile_value_noise(size, fx, fy, seed + o * 97)
        for i, val in enumerate(layer):
            total[i] += val * amp
        amp_sum += amp
        amp *= persistence
        fx = min(fx * 2, max_freq)
        fy = min(fy * 2, max_freq)
    inv_sum = 1.0 / amp_sum if amp_sum > 0.0 else 1.0
    return [v * inv_sum for v in total]


def _tile_brushed_metal(
    size: int,
    along_freq: int,
    across_freq: int,
    seed: int,
) -> list[float]:
    """Generate high-frequency anisotropic brushed-metal streaks (e.g. 24x3 stretch) in [0, 1]."""
    max_freq = max(4, size // 2)
    fx1 = min(max(1, along_freq), max_freq)
    fy1 = min(max(4, across_freq), max_freq)
    fx2 = min(max(2, along_freq * 2), max_freq)
    fy2 = min(max(8, across_freq * 2), max_freq)
    fx_broad = min(max(1, along_freq - 1), max_freq)
    fy_broad = min(max(6, across_freq // 3), max_freq)

    primary = _tile_value_noise(size, fx1, fy1, seed + 13)
    micro = _tile_value_noise(size, fx2, fy2, seed + 41)
    satin = _tile_value_noise(size, fx_broad, fy_broad, seed + 79)
    return [
        clamp01(0.52 * primary[i] + 0.30 * micro[i] + 0.18 * satin[i])
        for i in range(size * size)
    ]


def _tile_ridged_fbm(
    size: int,
    base_fx: int,
    base_fy: int,
    octaves: int,
    seed: int,
    sharpness: float = 2.2,
) -> list[float]:
    """Generate seamlessly tileable ridged crack/vein noise in [0, 1] (peaks = veins)."""
    total = [0.0] * (size * size)
    amp = 1.0
    amp_sum = 0.0
    max_freq = max(4, size // 2)
    fx = min(max(1, base_fx), max_freq)
    fy = min(max(1, base_fy), max_freq)
    for o in range(octaves):
        layer = _tile_value_noise(size, fx, fy, seed + o * 131)
        for i, val in enumerate(layer):
            ridge = 1.0 - abs(2.0 * val - 1.0)
            total[i] += (ridge**sharpness) * amp
        amp_sum += amp
        amp *= 0.5
        fx = min(fx * 2, max_freq)
        fy = min(fy * 2, max_freq)
    inv_sum = 1.0 / amp_sum if amp_sum > 0.0 else 1.0
    return [clamp01(v * inv_sum) for v in total]


def _tile_worley(size: int, cells: int, seed: int) -> tuple[list[float], list[float]]:
    """Generate tileable Worley cellular distance (F1) and border edge (F2 - F1)."""
    c = max(2, cells)
    pts_x = [[0.0] * c for _ in range(c)]
    pts_y = [[0.0] * c for _ in range(c)]
    for cy in range(c):
        for cx in range(c):
            pts_x[cy][cx] = cx + 0.14 + 0.72 * _hash01(cx, cy, seed + 17)
            pts_y[cy][cx] = cy + 0.14 + 0.72 * _hash01(cx, cy, seed + 53)

    f1_out = [0.0] * (size * size)
    edge_out = [0.0] * (size * size)
    inv_size = c / float(size)

    for py in range(size):
        gy = py * inv_size
        iy = int(gy)
        base = py * size
        for px in range(size):
            gx = px * inv_size
            ix = int(gx)
            d1 = 1e9
            d2 = 1e9
            for oy in (-1, 0, 1):
                ny = iy + oy
                wy = ny % c
                shift_y = ny - wy
                row_x = pts_x[wy]
                row_y = pts_y[wy]
                for ox in (-1, 0, 1):
                    nx = ix + ox
                    wx = nx % c
                    shift_x = nx - wx
                    dx = (row_x[wx] + shift_x) - gx
                    dy = (row_y[wx] + shift_y) - gy
                    d = dx * dx + dy * dy
                    if d < d1:
                        d2 = d1
                        d1 = d
                    elif d < d2:
                        d2 = d
            s1 = math.sqrt(d1)
            s2 = math.sqrt(d2)
            f1_out[base + px] = clamp01(s1)
            edge_out[base + px] = clamp01(s2 - s1)
    return f1_out, edge_out


def _height_to_normal_rgba(height: list[float], size: int, strength: float) -> list[float]:
    """Convert a tileable scalar heightfield [0, 1] into tangent-space OpenGL normal RGBA."""
    out = [0.0] * (size * size * 4)
    mask_idx = size - 1
    use_bitmask = (size & mask_idx) == 0

    for y in range(size):
        ym1 = (y - 1) & mask_idx if use_bitmask else (y - 1) % size
        yp1 = (y + 1) & mask_idx if use_bitmask else (y + 1) % size
        row_m = ym1 * size
        row_0 = y * size
        row_p = yp1 * size
        for x in range(size):
            xm1 = (x - 1) & mask_idx if use_bitmask else (x - 1) % size
            xp1 = (x + 1) & mask_idx if use_bitmask else (x + 1) % size

            tl = height[row_p + xm1]
            t = height[row_p + x]
            tr = height[row_p + xp1]
            l = height[row_0 + xm1]
            r = height[row_0 + xp1]
            bl = height[row_m + xm1]
            b = height[row_m + x]
            br = height[row_m + xp1]

            dh_dx = (tr + 2.0 * r + br) - (tl + 2.0 * l + bl)
            dh_dy = (tl + 2.0 * t + tr) - (bl + 2.0 * b + br)

            nx = -dh_dx * strength
            ny = -dh_dy * strength
            nz = 1.0
            inv_len = 1.0 / math.sqrt(nx * nx + ny * ny + nz * nz)
            idx = (row_0 + x) * 4
            out[idx] = nx * inv_len * 0.5 + 0.5
            out[idx + 1] = ny * inv_len * 0.5 + 0.5
            out[idx + 2] = nz * inv_len * 0.5 + 0.5
            out[idx + 3] = 1.0
    return out


def _scalar_to_rgba(values: list[float]) -> list[float]:
    out = [1.0] * (len(values) * 4)
    for i, v in enumerate(values):
        c = clamp01(v)
        idx = i * 4
        out[idx] = c
        out[idx + 1] = c
        out[idx + 2] = c
    return out


def _rgb_triples_to_rgba(
    r_vals: list[float],
    g_vals: list[float],
    b_vals: list[float],
) -> list[float]:
    n = len(r_vals)
    out = [1.0] * (n * 4)
    for i in range(n):
        idx = i * 4
        out[idx] = clamp01(r_vals[i])
        out[idx + 1] = clamp01(g_vals[i])
        out[idx + 2] = clamp01(b_vals[i])
    return out


def _mix_rgb(
    c0: tuple[float, float, float],
    c1: tuple[float, float, float],
    t: float,
) -> tuple[float, float, float]:
    return (
        c0[0] + (c1[0] - c0[0]) * t,
        c0[1] + (c1[1] - c0[1]) * t,
        c0[2] + (c1[2] - c0[2]) * t,
    )


def _scale_rgb(
    c: tuple[float, float, float],
    factor: float,
) -> tuple[float, float, float]:
    return (clamp01(c[0] * factor), clamp01(c[1] * factor), clamp01(c[2] * factor))


def _generate_preset_maps(
    preset: str,
    size: int,
    seed: int,
    tint_rgb: tuple[float, float, float] | None,
    emission_rgb: tuple[float, float, float] | None,
    roughness_scale: float,
) -> dict[str, Any]:
    """Synthesize deterministic albedo, roughness, height, normal, and optional emission maps."""
    count = size * size
    albedo_r = [0.5] * count
    albedo_g = [0.5] * count
    albedo_b = [0.5] * count
    roughness = [0.5] * count
    height = [0.5] * count
    emissive_r: list[float] | None = None
    emissive_g: list[float] | None = None
    emissive_b: list[float] | None = None

    default_metallic = 0.0
    default_normal_strength = 0.75
    bump_slope = 2.0
    default_emission_strength = 0.0

    if preset == "weathered_olive_armor":
        base_col = tint_rgb or hex_to_rgb("#3F4B2C")
        shadow_col = _scale_rgb(base_col, 0.87)
        sheen_col = (
            clamp01(base_col[0] * 1.13 + 0.016),
            clamp01(base_col[1] * 1.14 + 0.018),
            clamp01(base_col[2] * 1.12 + 0.014),
        )
        brush = _tile_brushed_metal(size, 3, 24, seed + 11)
        broad = _tile_fbm(size, 3, 3, 3, seed + 29)
        micro_pit = _tile_fbm(size, 14, 14, 2, seed + 47)
        scratches = _tile_ridged_fbm(size, 3, 18, 2, seed + 61, sharpness=4.5)
        default_metallic = 0.68
        default_normal_strength = 0.24
        bump_slope = 0.78
        for i in range(count):
            scratch = smoothstep(0.76, 0.96, scratches[i])
            tone = 0.48 * brush[i] + 0.36 * broad[i] + 0.16 * (1.0 - micro_pit[i])
            h = clamp01(
                0.50
                + 0.18 * (brush[i] - 0.5)
                + 0.07 * (broad[i] - 0.5)
                - 0.06 * (micro_pit[i] - 0.5)
                + 0.08 * scratch
            )
            height[i] = h
            c = _mix_rgb(shadow_col, base_col, smoothstep(0.18, 0.56, tone))
            c = _mix_rgb(c, sheen_col, clamp01(smoothstep(0.54, 0.92, tone) * 0.68 + scratch * 0.32))
            albedo_r[i], albedo_g[i], albedo_b[i] = c
            roughness[i] = clamp01(
                (
                    0.36
                    - 0.08 * (brush[i] - 0.5)
                    + 0.09 * (micro_pit[i] - 0.5)
                    + 0.04 * (0.5 - broad[i])
                    - 0.05 * scratch
                )
                * roughness_scale
            )

    elif preset == "hammered_dark_iron":
        base_col = tint_rgb or hex_to_rgb("#2A2F36")
        dark_col = _scale_rgb(base_col, 0.87)
        sheen_col = (
            clamp01(base_col[0] * 1.13 + 0.015),
            clamp01(base_col[1] * 1.14 + 0.017),
            clamp01(base_col[2] * 1.16 + 0.020),
        )
        brush = _tile_brushed_metal(size, 3, 24, seed + 71)
        cross_grain = _tile_value_noise(size, min(20, max(4, size // 2)), 4, seed + 83)
        broad = _tile_fbm(size, 3, 3, 3, seed + 103)
        micro_pit = _tile_fbm(size, 16, 16, 2, seed + 117)
        default_metallic = 0.84
        default_normal_strength = 0.22
        bump_slope = 0.72
        for i in range(count):
            streak = (brush[i] - 0.5) * 0.20 + (cross_grain[i] - 0.5) * 0.03
            h = clamp01(
                0.50
                + streak
                + 0.06 * (broad[i] - 0.5)
                - 0.06 * (micro_pit[i] - 0.5)
            )
            height[i] = h
            val = 0.52 * brush[i] + 0.34 * broad[i] + 0.14 * (1.0 - micro_pit[i])
            c = _mix_rgb(dark_col, base_col, smoothstep(0.16, 0.56, val))
            c = _mix_rgb(c, sheen_col, smoothstep(0.54, 0.92, val) * 0.72)
            albedo_r[i], albedo_g[i], albedo_b[i] = c
            roughness[i] = clamp01(
                (
                    0.34
                    - 0.09 * (brush[i] - 0.5)
                    + 0.09 * (micro_pit[i] - 0.5)
                    + 0.05 * (0.5 - broad[i])
                )
                * roughness_scale
            )

    elif preset == "aged_bronze_filigree":
        base_col = tint_rgb or hex_to_rgb("#8B6439")
        highlight_col = (
            clamp01(base_col[0] * 1.13 + 0.020),
            clamp01(base_col[1] * 1.11 + 0.015),
            clamp01(base_col[2] * 1.08 + 0.008),
        )
        tarnish_col = (
            clamp01(base_col[0] * 0.85),
            clamp01(base_col[1] * 0.87),
            clamp01(base_col[2] * 0.86),
        )
        brush = _tile_brushed_metal(size, 3, 24, seed + 137)
        broad = _tile_fbm(size, 3, 3, 3, seed + 151)
        filigree = _tile_ridged_fbm(size, 6, 6, 2, seed + 167, sharpness=2.4)
        micro_pit = _tile_fbm(size, 14, 14, 2, seed + 179)
        default_metallic = 0.86
        default_normal_strength = 0.25
        bump_slope = 0.80
        for i in range(count):
            relief = clamp01(0.46 * brush[i] + 0.30 * broad[i] + 0.24 * filigree[i])
            burnish = smoothstep(0.54, 0.90, relief)
            h = clamp01(
                0.50
                + 0.16 * (brush[i] - 0.5)
                + 0.11 * (filigree[i] - 0.5)
                + 0.06 * (broad[i] - 0.5)
                - 0.04 * (micro_pit[i] - 0.5)
            )
            height[i] = h
            c = _mix_rgb(tarnish_col, base_col, smoothstep(0.18, 0.56, relief))
            c = _mix_rgb(c, highlight_col, burnish * 0.72)
            albedo_r[i], albedo_g[i], albedo_b[i] = c
            roughness[i] = clamp01(
                (
                    0.32
                    - 0.08 * (brush[i] - 0.5)
                    - 0.05 * (filigree[i] - 0.5)
                    + 0.08 * (micro_pit[i] - 0.5)
                    + 0.04 * (0.5 - broad[i])
                )
                * roughness_scale
            )

    elif preset == "scarred_demon_skin":
        base_col = tint_rgb or hex_to_rgb("#4C3A33")
        deep_col = _scale_rgb(base_col, 0.80)
        scar_col = (
            clamp01(base_col[0] * 1.15 + 0.022),
            clamp01(base_col[1] * 1.11 + 0.015),
            clamp01(base_col[2] * 1.09 + 0.012),
        )
        sinew = _tile_fbm(size, 4, 18, 3, seed + 193)
        crevices = _tile_ridged_fbm(size, 5, 10, 2, seed + 211, sharpness=2.8)
        scars = _tile_ridged_fbm(size, 4, 12, 2, seed + 229, sharpness=3.8)
        fine = _tile_fbm(size, 12, 12, 2, seed + 241)
        default_metallic = 0.0
        default_normal_strength = 0.34
        bump_slope = 1.10
        for i in range(count):
            muscle = sinew[i]
            crevice = smoothstep(0.62, 0.94, crevices[i])
            scar_line = smoothstep(0.74, 0.96, scars[i])
            h = clamp01(
                0.48
                + 0.24 * (muscle - 0.5)
                + 0.06 * (fine[i] - 0.5)
                - 0.14 * crevice
                + 0.12 * scar_line
            )
            height[i] = h
            c = _mix_rgb(deep_col, base_col, smoothstep(0.20, 0.78, muscle))
            c = _mix_rgb(c, deep_col, crevice * 0.45)
            c = _mix_rgb(c, scar_col, scar_line * 0.48)
            albedo_r[i], albedo_g[i], albedo_b[i] = c
            roughness[i] = clamp01(
                (0.68 - 0.08 * (muscle - 0.5) + 0.08 * crevice - 0.06 * scar_line) * roughness_scale
            )

    elif preset == "cracked_obsidian_lava":
        base_col = tint_rgb or hex_to_rgb("#1A171A")
        edge_col = (
            clamp01(base_col[0] * 1.18 + 0.018),
            clamp01(base_col[1] * 1.15 + 0.014),
            clamp01(base_col[2] * 1.18 + 0.018),
        )
        lava_outer = emission_rgb or hex_to_rgb("#FF5A1A")
        lava_core = (
            clamp01(lava_outer[0] * 0.5 + 0.55),
            clamp01(lava_outer[1] * 0.5 + 0.44),
            clamp01(lava_outer[2] * 0.35 + 0.22),
        )
        cracks = _tile_ridged_fbm(size, 6, 6, 3, seed + 251, sharpness=4.4)
        _, cell_edge = _tile_worley(size, 6, seed + 269)
        granite = _tile_fbm(size, 8, 8, 3, seed + 283)
        emissive_r = [0.0] * count
        emissive_g = [0.0] * count
        emissive_b = [0.0] * count
        default_metallic = 0.22
        default_normal_strength = 0.42
        bump_slope = 1.35
        default_emission_strength = 3.2
        for i in range(count):
            cell_crack = 1.0 - smoothstep(0.008, 0.085, cell_edge[i])
            vein_crack = smoothstep(0.68, 0.94, cracks[i])
            lava_mask = clamp01(max(cell_crack * 0.95, vein_crack))
            hot_core = smoothstep(0.55, 0.94, lava_mask)
            h = clamp01(0.68 + 0.12 * (granite[i] - 0.5) - 0.58 * lava_mask)
            height[i] = h
            rock = _mix_rgb(base_col, edge_col, smoothstep(0.28, 0.82, granite[i]))
            lava_col = _mix_rgb(lava_outer, lava_core, hot_core)
            c = _mix_rgb(rock, lava_col, smoothstep(0.28, 0.78, lava_mask))
            albedo_r[i], albedo_g[i], albedo_b[i] = c
            em = smoothstep(0.30, 0.82, lava_mask)
            emissive_r[i] = lava_col[0] * em
            emissive_g[i] = lava_col[1] * em
            emissive_b[i] = lava_col[2] * em
            roughness[i] = clamp01((0.30 + 0.16 * granite[i] - 0.10 * lava_mask) * roughness_scale)

    elif preset == "gothic_stone":
        base_col = tint_rgb or hex_to_rgb("#393C42")
        mortar_col = _scale_rgb(base_col, 0.70)
        chisel_col = (
            clamp01(base_col[0] * 1.14 + 0.012),
            clamp01(base_col[1] * 1.14 + 0.012),
            clamp01(base_col[2] * 1.15 + 0.014),
        )
        fbm = _tile_fbm(size, 6, 6, 3, seed + 307)
        fine_grain = _tile_fbm(size, 14, 14, 2, seed + 319)
        rain = _tile_fbm(size, 14, 2, 3, seed + 331)
        chisel = _tile_ridged_fbm(size, 8, 8, 2, seed + 349, sharpness=2.2)
        default_metallic = 0.04
        default_normal_strength = 0.40
        bump_slope = 1.25
        rows = 4
        cols = 2
        inv_size = 1.0 / size
        for py in range(size):
            v = py * inv_size * rows
            row_idx = int(v)
            fv = v - row_idx
            stagger = 0.5 if (row_idx & 1) == 1 else 0.0
            base = py * size
            for px in range(size):
                i = base + px
                u = (px * inv_size * cols + stagger) % cols
                col_idx = int(u)
                fu = u - col_idx
                # Slight mortar wobble from stone fbm
                wobble = (fbm[i] - 0.5) * 0.035
                edge_v = min(fv, 1.0 - fv) + wobble
                edge_u = min(fu, 1.0 - fu) + wobble * 0.5
                mortar = 1.0 - min(smoothstep(0.02, 0.075, edge_v), smoothstep(0.015, 0.06, edge_u))
                block_var = (_hash01(col_idx, row_idx, seed + 373) - 0.5) * 0.12
                wet = smoothstep(0.58, 0.90, rain[i])
                h = clamp01(
                    0.58
                    + 0.16 * (fbm[i] - 0.5)
                    + 0.08 * (fine_grain[i] - 0.5)
                    + 0.08 * (chisel[i] - 0.5)
                    - 0.42 * mortar
                )
                height[i] = h
                stone = _scale_rgb(base_col, 1.0 + block_var)
                stone = _mix_rgb(stone, chisel_col, smoothstep(0.54, 0.88, chisel[i]) * 0.30)
                stone = _mix_rgb(stone, _scale_rgb(stone, 0.88), wet * 0.40)
                c = _mix_rgb(stone, mortar_col, mortar * 0.78)
                albedo_r[i], albedo_g[i], albedo_b[i] = c
                roughness[i] = clamp01(
                    (0.66 + 0.06 * (fine_grain[i] - 0.5) - 0.22 * wet + 0.14 * mortar)
                    * roughness_scale
                )

    elif preset == "glowing_plasma_acid":
        base_col = emission_rgb or tint_rgb or hex_to_rgb("#5CD2EB")
        core_col = (
            clamp01(base_col[0] * 0.45 + 0.58),
            clamp01(base_col[1] * 0.45 + 0.58),
            clamp01(base_col[2] * 0.45 + 0.58),
        )
        dark_col = _scale_rgb(base_col, 0.66)
        swirl = _tile_fbm(size, 5, 5, 3, seed + 401)
        filaments = _tile_ridged_fbm(size, 6, 6, 2, seed + 419, sharpness=2.4)
        default_metallic = 0.05
        default_normal_strength = 0.22
        bump_slope = 0.75
        default_emission_strength = 2.6
        for i in range(count):
            energy = clamp01(0.56 * swirl[i] + 0.44 * filaments[i])
            height[i] = clamp01(0.40 + 0.30 * energy)
            c = _mix_rgb(dark_col, base_col, smoothstep(0.18, 0.62, energy))
            c = _mix_rgb(c, core_col, smoothstep(0.64, 0.94, energy))
            albedo_r[i], albedo_g[i], albedo_b[i] = c
            roughness[i] = clamp01((0.34 - 0.12 * energy) * roughness_scale)

    elif preset == "oiled_walnut_leather":
        base_col = tint_rgb or hex_to_rgb("#3E2618")
        dark_col = _scale_rgb(base_col, 0.80)
        warm_col = (
            clamp01(base_col[0] * 1.15 + 0.016),
            clamp01(base_col[1] * 1.13 + 0.012),
            clamp01(base_col[2] * 1.10 + 0.008),
        )
        grain = _tile_fbm(size, 3, 18, 3, seed + 443)
        fine_pore = _tile_fbm(size, 14, 14, 2, seed + 461)
        wear = _tile_fbm(size, 4, 4, 3, seed + 479)
        default_metallic = 0.0
        default_normal_strength = 0.30
        bump_slope = 0.95
        for i in range(count):
            fiber = 0.5 + 0.5 * math.sin((grain[i] * 6.0 + wear[i] * 2.0) * math.pi)
            h = clamp01(
                0.48
                + 0.20 * (fiber - 0.5)
                + 0.08 * (fine_pore[i] - 0.5)
                + 0.05 * (wear[i] - 0.5)
            )
            height[i] = h
            c = _mix_rgb(dark_col, base_col, clamp01(0.32 + 0.68 * fiber))
            c = _mix_rgb(c, warm_col, smoothstep(0.54, 0.90, wear[i] * 0.65 + fiber * 0.35) * 0.45)
            albedo_r[i], albedo_g[i], albedo_b[i] = c
            roughness[i] = clamp01(
                (0.64 - 0.10 * wear[i] + 0.06 * (fine_pore[i] - 0.5)) * roughness_scale
            )
    else:
        raise ValueError(
            f"Unknown PBR preset {preset!r}. Expected one of: {', '.join(PRESET_NAMES)}"
        )

    return {
        "albedo_rgba": _rgb_triples_to_rgba(albedo_r, albedo_g, albedo_b),
        "roughness_rgba": _scalar_to_rgba(roughness),
        "normal_rgba": _height_to_normal_rgba(height, size, bump_slope),
        "emissive_rgba": (
            _rgb_triples_to_rgba(emissive_r, emissive_g, emissive_b)
            if emissive_r is not None and emissive_g is not None and emissive_b is not None
            else None
        ),
        "metallic": default_metallic,
        "normal_strength": default_normal_strength,
        "emission_strength": default_emission_strength,
    }


def _get_or_create_packed_image(
    bpy: Any,
    img_name: str,
    size: int,
    rgba_pixels: list[float],
    *,
    colorspace: str,
) -> Any:
    existing = bpy.data.images.get(img_name)
    if existing is not None:
        return existing
    img = bpy.data.images.new(name=img_name, width=size, height=size, alpha=False)
    img.colorspace_settings.name = colorspace
    img.pixels.foreach_set(rgba_pixels)
    img.pack()
    return img


def _normalize_preset(preset: str) -> str:
    canonical = PRESET_ALIASES.get(preset, preset)
    if canonical not in PRESET_NAMES:
        raise ValueError(
            f"Unknown PBR preset {preset!r}. Expected one of: {', '.join(PRESET_NAMES)}"
        )
    return canonical


def make_pbr_material(
    bpy: Any,
    name: str,
    preset: str,
    *,
    tint_hex: str | None = None,
    emission_hex: str | None = None,
    emission_strength: float = 0.0,
    tex_size: int = 128,
    seed: int = 1,
    normal_strength: float | None = None,
    metallic: float | None = None,
    roughness_scale: float = 1.0,
) -> Any:
    """Create a glTF 2.0-ready Principled BSDF material with packed albedo, roughness & normal maps."""
    canonical = _normalize_preset(preset)
    size = max(32, min(256, int(tex_size)))
    tint_key = tint_hex.strip().lstrip("#").lower() if tint_hex else "def"
    em_key = emission_hex.strip().lstrip("#").lower() if emission_hex else "def"
    r_key = f"{int(round(roughness_scale * 100))}"

    base_cache_key = f"pbr_{canonical}_s{seed}_n{size}"
    albedo_img_name = f"{base_cache_key}_t{tint_key}_e{em_key}_alb"
    rough_img_name = f"{base_cache_key}_r{r_key}_rgh"
    norm_img_name = f"{base_cache_key}_nrm"
    em_img_name = f"{base_cache_key}_t{tint_key}_e{em_key}_emi"

    has_albedo = bpy.data.images.get(albedo_img_name) is not None
    has_rough = bpy.data.images.get(rough_img_name) is not None
    has_norm = bpy.data.images.get(norm_img_name) is not None
    has_separate_emissive = canonical == "cracked_obsidian_lava"
    has_em = (not has_separate_emissive) or (bpy.data.images.get(em_img_name) is not None)

    maps: dict[str, Any] | None = None
    if not (has_albedo and has_rough and has_norm and has_em):
        tint_rgb = hex_to_rgb(tint_hex) if tint_hex else None
        em_rgb = hex_to_rgb(emission_hex) if emission_hex else None
        maps = _generate_preset_maps(canonical, size, seed, tint_rgb, em_rgb, roughness_scale)

    albedo_img = (
        bpy.data.images.get(albedo_img_name)
        if has_albedo
        else _get_or_create_packed_image(
            bpy, albedo_img_name, size, maps["albedo_rgba"], colorspace="sRGB"
        )
    )
    rough_img = (
        bpy.data.images.get(rough_img_name)
        if has_rough
        else _get_or_create_packed_image(
            bpy, rough_img_name, size, maps["roughness_rgba"], colorspace="Non-Color"
        )
    )
    norm_img = (
        bpy.data.images.get(norm_img_name)
        if has_norm
        else _get_or_create_packed_image(
            bpy, norm_img_name, size, maps["normal_rgba"], colorspace="Non-Color"
        )
    )
    em_img = None
    if has_separate_emissive:
        if has_em:
            em_img = bpy.data.images.get(em_img_name)
        elif maps is not None and maps["emissive_rgba"] is not None:
            em_img = _get_or_create_packed_image(
                bpy, em_img_name, size, maps["emissive_rgba"], colorspace="sRGB"
            )
    elif canonical == "glowing_plasma_acid":
        em_img = albedo_img

    default_meta: dict[str, tuple[float, float, float]] = {
        "weathered_olive_armor": (0.68, 0.24, 0.0),
        "hammered_dark_iron": (0.84, 0.22, 0.0),
        "aged_bronze_filigree": (0.86, 0.25, 0.0),
        "scarred_demon_skin": (0.0, 0.34, 0.0),
        "cracked_obsidian_lava": (0.22, 0.42, 3.2),
        "gothic_stone": (0.04, 0.40, 0.0),
        "glowing_plasma_acid": (0.05, 0.22, 2.6),
        "oiled_walnut_leather": (0.0, 0.30, 0.0),
    }
    def_metal, def_norm, def_em_str = default_meta[canonical]
    final_metallic = def_metal if metallic is None else clamp01(metallic)
    final_normal_str = def_norm if normal_strength is None else max(0.0, normal_strength)
    final_em_str = emission_strength if emission_strength > 0.0 else def_em_str

    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nodes = nt.nodes
    links = nt.links

    bsdf = nodes.get("Principled BSDF")
    if bsdf is None:
        bsdf = nodes.new("ShaderNodeBsdfPrincipled")

    bsdf.inputs["Metallic"].default_value = final_metallic

    # Albedo texture -> Base Color
    tex_alb = nodes.new("ShaderNodeTexImage")
    tex_alb.image = albedo_img
    tex_alb.location = (-520, 300)
    links.new(tex_alb.outputs["Color"], bsdf.inputs["Base Color"])

    # Roughness texture -> Roughness
    tex_rgh = nodes.new("ShaderNodeTexImage")
    tex_rgh.image = rough_img
    tex_rgh.location = (-520, 20)
    links.new(tex_rgh.outputs["Color"], bsdf.inputs["Roughness"])

    # Tangent-space Normal Map -> ShaderNodeNormalMap -> Normal (glTF 2.0 compliant!)
    tex_nrm = nodes.new("ShaderNodeTexImage")
    tex_nrm.image = norm_img
    tex_nrm.location = (-680, -280)
    nrm_node = nodes.new("ShaderNodeNormalMap")
    nrm_node.space = "TANGENT"
    nrm_node.inputs["Strength"].default_value = final_normal_str
    nrm_node.location = (-340, -280)
    links.new(tex_nrm.outputs["Color"], nrm_node.inputs["Color"])
    links.new(nrm_node.outputs["Normal"], bsdf.inputs["Normal"])

    # Optional Emission (textured for lava/plasma presets, or uniform when emission_hex requested)
    if em_img is not None and final_em_str > 0.0:
        tex_em = nodes.new("ShaderNodeTexImage")
        tex_em.image = em_img
        tex_em.location = (-520, -560)
        if "Emission Color" in bsdf.inputs:
            links.new(tex_em.outputs["Color"], bsdf.inputs["Emission Color"])
        if "Emission Strength" in bsdf.inputs:
            bsdf.inputs["Emission Strength"].default_value = final_em_str
    elif emission_hex is not None and emission_strength > 0.0:
        er, eg, eb = hex_to_linear(emission_hex)
        if "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = (er, eg, eb, 1.0)
        if "Emission Strength" in bsdf.inputs:
            bsdf.inputs["Emission Strength"].default_value = emission_strength

    return mat


def _apply_box_uvs_to_bmesh(bm: bmesh.types.BMesh, scale: float) -> None:
    uv_layer = bm.loops.layers.uv.verify()
    s = scale if scale > 0.0 else 1.0
    for face in bm.faces:
        n = face.normal
        ax = abs(n.x)
        ay = abs(n.y)
        az = abs(n.z)
        if ax >= ay and ax >= az:
            # Project onto Y-Z plane
            sign = 1.0 if n.x >= 0.0 else -1.0
            for loop in face.loops:
                co = loop.vert.co
                loop[uv_layer].uv = (co.y * sign * s, co.z * s)
        elif ay >= ax and ay >= az:
            # Project onto X-Z plane
            sign = -1.0 if n.y >= 0.0 else 1.0
            for loop in face.loops:
                co = loop.vert.co
                loop[uv_layer].uv = (co.x * sign * s, co.z * s)
        else:
            # Project onto X-Y plane
            sign = 1.0 if n.z >= 0.0 else -1.0
            for loop in face.loops:
                co = loop.vert.co
                loop[uv_layer].uv = (co.x * s, co.y * sign * s)


def apply_box_uvs(target: Any, scale: float = 1.0) -> None:
    """Apply deterministic triplanar/box-projected UVs to a BMesh OR Blender mesh Object."""
    if isinstance(target, bmesh.types.BMesh):
        _apply_box_uvs_to_bmesh(target, scale)
        return
    if hasattr(target, "data") and getattr(target, "type", None) == "MESH" and target.data is not None:
        bm = bmesh.new()
        bm.from_mesh(target.data)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        _apply_box_uvs_to_bmesh(bm, scale)
        bm.to_mesh(target.data)
        bm.free()
        target.data.update()
        return
    raise TypeError(f"apply_box_uvs expected a BMesh or mesh Object, got {type(target)!r}")


def new_sculpted_object(
    bpy: Any,
    name: str,
    bm: bmesh.types.BMesh,
    materials: Any,
    *,
    smooth: bool = True,
    uv_scale: float = 1.0,
    pivot_local: tuple[float, float, float] = (0.0, 0.0, 0.0),
    parent: Any = None,
    subsurf_levels: int = 0,
) -> Any:
    """Finalize a sculpted BMesh into a smooth, box-UV'd Blender mesh Object with exact pivot."""
    px, py, pz = pivot_local
    if abs(px) > 1e-8 or abs(py) > 1e-8 or abs(pz) > 1e-8:
        shift = Vector((-px, -py, -pz))
        for vert in bm.verts:
            vert.co += shift

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    _apply_box_uvs_to_bmesh(bm, uv_scale)

    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()

    poly_count = len(mesh.polygons)
    if poly_count > 0:
        mesh.polygons.foreach_set("use_smooth", [bool(smooth)] * poly_count)
        mesh.update()

    obj = bpy.data.objects.new(name, mesh)
    obj.location = (px, py, pz)
    bpy.context.scene.collection.objects.link(obj)

    if parent is not None:
        obj.parent = parent

    if isinstance(materials, (list, tuple)):
        for mat in materials:
            obj.data.materials.append(mat)
    elif materials is not None:
        obj.data.materials.append(materials)

    if subsurf_levels > 0:
        mod = obj.modifiers.new(name="Subsurf", type="SUBSURF")
        mod.levels = int(subsurf_levels)
        mod.render_levels = int(subsurf_levels)

    return obj
