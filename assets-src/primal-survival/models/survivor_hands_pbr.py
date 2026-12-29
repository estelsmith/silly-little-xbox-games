"""High-craft 1024px UV-PBR First-Person Organic Survivor Hands for Primal Survival.

Replaces the low-poly cylinder/capsule viewmodel arms with anatomically sculpted,
smooth-shaded organic hands & forearms tailored to Primal Survival's ARK-inspired
aesthetic:
  - Sculpted anatomical forearms (brachioradialis taper, wrist tendons, ulna ridge)
  - Lofted organic palms with palmar arch, thenar/hypothenar pads & dorsal knuckles
  - 5 individually articulated multi-phalanx fingers + opposable thumb per hand with
    subtle knuckle joint ridges and contoured keratin fingernails
  - Overlapping olive-tan woven linen cloth wrist wraps with 3D fold lips & tie knot
  - Stitched dark-brown rawhide bracer with rolled leather cuffs & criss-cross lacing
  - Dermal-flush machined brushed gunmetal Specimen Implant bezel on inner left wrist
  - Separate child mesh `CodexCrystal` (faceted glowing cyan diamond) for runtime pulse

Coordinate & Node Contract (Babylon.js glTF `__root__` -> `x_B = -x_b, y_B = +z_b, z_B = -y_b`):
  - `SurvivorHandLeft` (local origin 1:1 with `entities3d.ts` `leftArmPivot`)
    - child `CodexCrystal` (local origin at diamond center on inner left wrist)
  - `SurvivorHandRightGrip` (local origin 1:1 with `entities3d.ts` `rightArmVisuals`,
    5-finger curled grip cavity wrapping tool handle axis `(x_B=-0.002, z_B=+0.056)`)
  - `SurvivorHandRightBow` (local origin 1:1 with `entities3d.ts` `rightArmVisuals`,
    2H Tranq Bow Mediterranean string-hook / nock-pinch draw pose)

In the .glb root scene, `SurvivorHandLeft` is placed at Blender `(+0.19, 0, 0)`,
`SurvivorHandRightGrip` at `(0, 0, 0)`, and `SurvivorHandRightBow` at `(-0.19, 0, 0)`
so all 3 sculpted hands are cleanly separated for 4-angle studio inspection while
maintaining an exact `0.65m` combined max extent (`scale_factor = 1.0`). At runtime,
zeroing each node's local position under its respective `__root__`-aligned pivot maps
every vertex 1:1 onto `leftArmPivot` / `rightArmVisuals`.
"""

from __future__ import annotations

import math
import os
import re
import tempfile
from typing import Any

import bmesh
import numpy as np
from mathutils import Euler, Matrix, Vector


# ---------------------------------------------------------------------------
# Coordinate Conversion: Babylon Local (Right=+X, Up=+Y, Forward=+Z) -> Blender
# ---------------------------------------------------------------------------


def b2bl(x: float, y: float, z: float) -> tuple[float, float, float]:
    """Convert Babylon local point (under glTF __root__) into Blender authoring space."""
    return (-float(x), -float(z), float(y))


def b2bl_v(pt: tuple[float, float, float]) -> Vector:
    return Vector(b2bl(pt[0], pt[1], pt[2]))


# ---------------------------------------------------------------------------
# Fast Vectorized Periodic Noise & 1024px UV-PBR Texture Generators
# ---------------------------------------------------------------------------


def _srgb_to_linear(c: float) -> float:
    c = max(0.0, min(1.0, float(c)))
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def _safe_name(name: str) -> str:
    return re.sub(r"[^A-Za-z0-9_.-]+", "_", name).strip("_") or "tex"


def _smoothstep(edge0: float, edge1: float, x: np.ndarray) -> np.ndarray:
    t = np.clip((x - edge0) / max(1e-6, edge1 - edge0), 0.0, 1.0)
    return (t * t * (3.0 - 2.0 * t)).astype(np.float32)


def _lerp_rgb(
    c0: tuple[float, float, float],
    c1: tuple[float, float, float],
    t: np.ndarray,
) -> np.ndarray:
    tt = np.clip(t, 0.0, 1.0)[..., None]
    a = np.array(c0, dtype=np.float32)[None, None, :]
    b = np.array(c1, dtype=np.float32)[None, None, :]
    return (a + (b - a) * tt).astype(np.float32)


def _mix_rgb(
    base: np.ndarray,
    overlay: tuple[float, float, float] | np.ndarray,
    mask: np.ndarray,
) -> np.ndarray:
    m = np.clip(mask, 0.0, 1.0)[..., None]
    ov = overlay if isinstance(overlay, np.ndarray) else np.array(overlay, dtype=np.float32)[None, None, :]
    return (base * (1.0 - m) + ov * m).astype(np.float32)


def _periodic_value_noise(size: int, freq_y: int, freq_x: int, rng: np.random.Generator) -> np.ndarray:
    fy = max(1, int(freq_y))
    fx = max(1, int(freq_x))
    grid = rng.random((fy, fx), dtype=np.float32)
    gy = np.linspace(0.0, float(fy), size, endpoint=False, dtype=np.float32)
    gx = np.linspace(0.0, float(fx), size, endpoint=False, dtype=np.float32)
    iy0 = np.floor(gy).astype(np.int32) % fy
    ix0 = np.floor(gx).astype(np.int32) % fx
    iy1 = (iy0 + 1) % fy
    ix1 = (ix0 + 1) % fx
    ty = gy - np.floor(gy)
    tx = gx - np.floor(gx)
    sy = (ty * ty * (3.0 - 2.0 * ty))[:, None]
    sx = (tx * tx * (3.0 - 2.0 * tx))[None, :]
    c00 = grid[iy0[:, None], ix0[None, :]]
    c10 = grid[iy0[:, None], ix1[None, :]]
    c01 = grid[iy1[:, None], ix0[None, :]]
    c11 = grid[iy1[:, None], ix1[None, :]]
    top = c00 + (c10 - c00) * sx
    bot = c01 + (c11 - c01) * sx
    return (top + (bot - top) * sy).astype(np.float32)


def _gen_fbm(size: int, seed: int, octaves: int = 4, base_freq: int = 4) -> np.ndarray:
    rng = np.random.default_rng(int(seed))
    out = np.zeros((size, size), dtype=np.float32)
    amp = 1.0
    total = 0.0
    freq = max(1, int(base_freq))
    for _ in range(max(1, int(octaves))):
        out += _periodic_value_noise(size, freq, freq, rng) * amp
        total += amp
        amp *= 0.5
        freq = min(size, freq * 2)
    out /= max(1e-6, total)
    lo, hi = float(out.min()), float(out.max())
    if hi - lo > 1e-5:
        out = (out - lo) / (hi - lo)
    return out.astype(np.float32)


def _gen_aniso_fbm(size: int, seed: int, freq_y: int, freq_x: int, octaves: int = 3) -> np.ndarray:
    rng = np.random.default_rng(int(seed))
    out = np.zeros((size, size), dtype=np.float32)
    amp = 1.0
    total = 0.0
    fy = max(1, int(freq_y))
    fx = max(1, int(freq_x))
    for _ in range(max(1, int(octaves))):
        out += _periodic_value_noise(size, fy, fx, rng) * amp
        total += amp
        amp *= 0.5
        fy = min(size, fy * 2)
        fx = min(size, fx * 2)
    out /= max(1e-6, total)
    return np.clip(out, 0.0, 1.0).astype(np.float32)


def _gen_worley(size: int, seed: int, cells: int = 12) -> tuple[np.ndarray, np.ndarray]:
    rng = np.random.default_rng(int(seed))
    c = max(2, int(cells))
    px = rng.random((c, c), dtype=np.float32)
    py = rng.random((c, c), dtype=np.float32)
    yv, xv = np.mgrid[0:size, 0:size].astype(np.float32)
    yv = yv * (c / float(size))
    xv = xv * (c / float(size))
    cy = np.floor(yv).astype(np.int32) % c
    cx = np.floor(xv).astype(np.int32) % c
    fy = yv - np.floor(yv)
    fx = xv - np.floor(xv)
    d1 = np.full((size, size), 10.0, dtype=np.float32)
    d2 = np.full((size, size), 10.0, dtype=np.float32)
    for dy in (-1, 0, 1):
        ny = (cy + dy) % c
        for dx in (-1, 0, 1):
            nx = (cx + dx) % c
            ox = dx + px[ny, nx] - fx
            oy = dy + py[ny, nx] - fy
            dist = np.sqrt(ox * ox + oy * oy)
            closer = dist < d1
            d2 = np.where(closer, d1, np.minimum(d2, dist))
            d1 = np.where(closer, dist, d1)
    return np.clip(d1 / 1.15, 0.0, 1.0).astype(np.float32), np.clip((d2 - d1) / 0.85, 0.0, 1.0).astype(np.float32)


def _height_to_normal(height: np.ndarray, strength: float = 2.6) -> np.ndarray:
    h = np.asarray(height, dtype=np.float32)
    gx = (
        (np.roll(np.roll(h, -1, axis=1), -1, axis=0) - np.roll(np.roll(h, 1, axis=1), -1, axis=0))
        + 2.0 * (np.roll(h, -1, axis=1) - np.roll(h, 1, axis=1))
        + (np.roll(np.roll(h, -1, axis=1), 1, axis=0) - np.roll(np.roll(h, 1, axis=1), 1, axis=0))
    ) * (0.25 * strength)
    gy = (
        (np.roll(np.roll(h, -1, axis=0), -1, axis=1) - np.roll(np.roll(h, 1, axis=0), -1, axis=1))
        + 2.0 * (np.roll(h, -1, axis=0) - np.roll(h, 1, axis=0))
        + (np.roll(np.roll(h, -1, axis=0), 1, axis=1) - np.roll(np.roll(h, 1, axis=0), 1, axis=1))
    ) * (0.25 * strength)
    nz = np.ones_like(h, dtype=np.float32)
    inv_len = 1.0 / np.sqrt(gx * gx + gy * gy + nz * nz + 1e-8)
    nrm = np.stack([-gx * inv_len * 0.5 + 0.5, -gy * inv_len * 0.5 + 0.5, nz * inv_len * 0.5 + 0.5], axis=-1)
    return np.clip(nrm, 0.0, 1.0).astype(np.float32)


def _pack_image(
    bpy: Any,
    name: str,
    rgb: np.ndarray,
    *,
    colorspace: str = "sRGB",
    jpeg_quality: int = 86,
) -> Any:
    arr = np.asarray(rgb, dtype=np.float32)
    if arr.ndim == 2:
        arr = np.stack([arr, arr, arr], axis=-1)
    h, w = int(arr.shape[0]), int(arr.shape[1])
    rgba = np.ones((h, w, 4), dtype=np.float32)
    rgba[:, :, :3] = np.clip(arr[:, :, :3], 0.0, 1.0)
    img = bpy.data.images.new(name=name, width=w, height=h, alpha=False)
    img.colorspace_settings.name = colorspace
    img.pixels.foreach_set(rgba.ravel())
    with tempfile.TemporaryDirectory(prefix="slxg_hands_") as tmpdir:
        tmp_path = os.path.join(tmpdir, f"{_safe_name(name)}.jpg")
        img.filepath_raw = tmp_path
        img.file_format = "JPEG"
        img.save(filepath=tmp_path, quality=max(60, min(95, int(jpeg_quality))))
        img.pack()
    img.colorspace_settings.name = colorspace
    return img


def _make_pbr_material(
    bpy: Any,
    name: str,
    albedo: np.ndarray,
    *,
    roughness_map: np.ndarray | None = None,
    bump_map: np.ndarray | None = None,
    bump_strength: float = 0.42,
    normal_slope: float = 2.6,
    metallic: float | np.ndarray = 0.0,
    roughness: float = 0.65,
    emission_rgb: np.ndarray | None = None,
    emission_color: tuple[float, float, float] | None = None,
    emission_strength: float = 0.0,
    jpeg_quality: int = 86,
) -> Any:
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF") or nt.nodes.new("ShaderNodeBsdfPrincipled")

    alb_img = _pack_image(bpy, f"{name}_albedo", albedo, colorspace="sRGB", jpeg_quality=jpeg_quality)
    alb_node = nt.nodes.new("ShaderNodeTexImage")
    alb_node.image = alb_img
    nt.links.new(alb_node.outputs["Color"], bsdf.inputs["Base Color"])

    if roughness_map is not None:
        rmap = np.clip(np.asarray(roughness_map, dtype=np.float32), 0.04, 1.0)
        h, w = rmap.shape
        if isinstance(metallic, np.ndarray):
            mmap = np.clip(metallic, 0.0, 1.0).astype(np.float32)
        else:
            mmap = np.full((h, w), max(0.0, min(1.0, float(metallic))), dtype=np.float32)
        orm = np.stack([np.ones((h, w), dtype=np.float32), rmap, mmap], axis=-1)
        orm_img = _pack_image(bpy, f"{name}_orm", orm, colorspace="Non-Color", jpeg_quality=jpeg_quality - 4)
        orm_node = nt.nodes.new("ShaderNodeTexImage")
        orm_node.image = orm_img
        sep = nt.nodes.new("ShaderNodeSeparateColor")
        nt.links.new(orm_node.outputs["Color"], sep.inputs["Color"])
        nt.links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
        nt.links.new(sep.outputs["Blue"], bsdf.inputs["Metallic"])
    else:
        bsdf.inputs["Roughness"].default_value = max(0.04, min(1.0, float(roughness)))
        bsdf.inputs["Metallic"].default_value = max(0.0, min(1.0, float(metallic)))

    if bump_map is not None and bump_strength > 1e-4:
        nrm_rgb = _height_to_normal(bump_map, strength=normal_slope)
        nrm_img = _pack_image(bpy, f"{name}_normal", nrm_rgb, colorspace="Non-Color", jpeg_quality=jpeg_quality - 2)
        nrm_tex = nt.nodes.new("ShaderNodeTexImage")
        nrm_tex.image = nrm_img
        nrm_node = nt.nodes.new("ShaderNodeNormalMap")
        nrm_node.inputs["Strength"].default_value = float(bump_strength)
        nt.links.new(nrm_tex.outputs["Color"], nrm_node.inputs["Color"])
        nt.links.new(nrm_node.outputs["Normal"], bsdf.inputs["Normal"])

    if emission_rgb is not None and emission_strength > 0.0:
        em_img = _pack_image(bpy, f"{name}_emissive", emission_rgb, colorspace="sRGB", jpeg_quality=jpeg_quality)
        em_tex = nt.nodes.new("ShaderNodeTexImage")
        em_tex.image = em_img
        if "Emission Color" in bsdf.inputs:
            nt.links.new(em_tex.outputs["Color"], bsdf.inputs["Emission Color"])
        if "Emission Strength" in bsdf.inputs:
            bsdf.inputs["Emission Strength"].default_value = float(emission_strength)
    elif emission_color is not None and emission_strength > 0.0:
        if "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = (
                _srgb_to_linear(emission_color[0]),
                _srgb_to_linear(emission_color[1]),
                _srgb_to_linear(emission_color[2]),
                1.0,
            )
        if "Emission Strength" in bsdf.inputs:
            bsdf.inputs["Emission Strength"].default_value = float(emission_strength)

    return mat


def gen_survivor_skin_maps(size: int = 1024, seed: int = 701) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """1024px weathered sun-tanned island survivor skin: pores, knuckle creases, freckles, veins & grime."""
    yv, xv = np.mgrid[0:size, 0:size].astype(np.float32) / float(size)

    n_macro = _gen_fbm(size, seed, octaves=4, base_freq=5)
    n_subdermal = _gen_fbm(size, seed + 1, octaves=4, base_freq=9)
    n_pore = _gen_fbm(size, seed + 2, octaves=3, base_freq=64)
    n_micro = _gen_fbm(size, seed + 3, octaves=3, base_freq=112)
    n_vein = 1.0 - np.abs(2.0 * _gen_aniso_fbm(size, seed + 4, freq_y=4, freq_x=14, octaves=4) - 1.0)
    n_crease = 1.0 - np.abs(2.0 * _gen_aniso_fbm(size, seed + 5, freq_y=28, freq_x=6, octaves=3) - 1.0)
    f1_pore, _ = _gen_worley(size, seed + 6, cells=42)

    # Rich sun-tanned warm bronze-olive skin matching survivor.png (never pale/chalky)
    albedo = _lerp_rgb(
        (0.455, 0.295, 0.205),
        (0.645, 0.452, 0.330),
        np.clip(n_macro * 0.65 + n_subdermal * 0.35, 0.0, 1.0),
    )

    # Warm reddish-terracotta blood-flow undertone around knuckles & dorsal skin
    flush = _smoothstep(0.45, 0.84, n_subdermal * 0.72 + n_macro * 0.28) * 0.20
    albedo = _mix_rgb(albedo, (0.56, 0.27, 0.19), flush)

    # Subtle weathered blue-green forearm veins underneath skin
    vein_mask = _smoothstep(0.84, 0.96, n_vein) * _smoothstep(0.35, 0.78, n_macro) * 0.16
    albedo = _mix_rgb(albedo, (0.25, 0.27, 0.24), vein_mask)

    # Sun-baked freckles & small outdoor abrasions
    freckle = _smoothstep(0.76, 0.91, n_pore * 0.62 + n_micro * 0.38) * _smoothstep(0.42, 0.85, n_macro) * 0.24
    albedo = _mix_rgb(albedo, (0.31, 0.19, 0.125), freckle)

    # Fine transverse knuckle/skin crease lines
    crease_lines = _smoothstep(0.74, 0.95, n_crease) * (0.5 + 0.5 * np.sin(yv * 54.0 * math.pi + n_macro * 4.0))
    albedo = _mix_rgb(albedo, (0.28, 0.175, 0.12), crease_lines * 0.26)

    # Subtle beach earth, soot & trail grime settled in crevices
    grime = _smoothstep(0.64, 0.88, n_subdermal * 0.55 + n_pore * 0.45) * 0.22
    albedo = _mix_rgb(albedo, (0.22, 0.165, 0.125), grime)

    # Natural satin-matte skin roughness (0.52..0.76) with oil sheen on high points & dusty grime
    rough = np.clip(
        0.61 + (1.0 - f1_pore) * 0.08 + crease_lines * 0.10 + grime * 0.11 - flush * 0.05,
        0.48,
        0.80,
    ).astype(np.float32)

    # Micro-skin normal: pore dimples, micro-wrinkles, subtle veins & knuckle crease grooves
    bump = np.clip(
        0.52
        - (1.0 - f1_pore) * 0.20
        + (n_micro - 0.5) * 0.18
        - crease_lines * 0.26
        + vein_mask * 0.22
        + (n_macro - 0.5) * 0.08,
        0.0,
        1.0,
    ).astype(np.float32)

    return np.clip(albedo, 0.0, 1.0).astype(np.float32), rough[::2, ::2].copy(), bump


def gen_fingernail_maps(size: int = 256, seed: int = 719) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """256px realistic keratin fingernails with pale lunula, warm nail bed & slight trail dirt."""
    yv, _xv = np.mgrid[0:size, 0:size].astype(np.float32) / float(size)
    n_ridge = _gen_aniso_fbm(size, seed, freq_y=4, freq_x=28, octaves=3)
    n_wear = _gen_fbm(size, seed + 1, octaves=3, base_freq=8)

    # Cuticle lunula -> pink-tan nail bed -> pale ivory tip
    albedo = _lerp_rgb((0.68, 0.52, 0.43), (0.76, 0.64, 0.54), _smoothstep(0.18, 0.82, yv))
    tip_mask = _smoothstep(0.76, 0.94, yv)
    albedo = _mix_rgb(albedo, (0.80, 0.74, 0.64), tip_mask * 0.68)
    dirt = _smoothstep(0.60, 0.88, n_wear) * tip_mask * 0.35
    albedo = _mix_rgb(albedo, (0.28, 0.21, 0.15), dirt)

    rough = np.clip(0.36 + (n_ridge - 0.5) * 0.08 + dirt * 0.28, 0.26, 0.72).astype(np.float32)
    bump = np.clip(0.50 + (n_ridge - 0.5) * 0.24, 0.0, 1.0).astype(np.float32)
    return np.clip(albedo, 0.0, 1.0).astype(np.float32), rough, bump


def gen_linen_wrap_maps(size: int = 1024, seed: int = 733) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """1024px olive-tan woven island linen wrist wrap with coarse slub weave, fold seams & salt wear."""
    yv, xv = np.mgrid[0:size, 0:size].astype(np.float32) / float(size)
    n_macro = _gen_fbm(size, seed, octaves=4, base_freq=5)
    n_slub = _gen_aniso_fbm(size, seed + 1, freq_y=12, freq_x=48, octaves=3)
    n_stain = _gen_fbm(size, seed + 2, octaves=4, base_freq=8)

    uw = xv + (n_macro - 0.5) * 0.018
    vw = yv + (n_macro - 0.5) * 0.016

    # Crisp over-under basket weave (coarse primitive cloth)
    warp = 0.5 + 0.5 * np.sin(uw * 116.0 * math.pi)
    weft = 0.5 + 0.5 * np.sin(vw * 116.0 * math.pi)
    checker = (((np.floor(uw * 116.0) + np.floor(vw * 116.0)) % 2.0) < 1.0).astype(np.float32)
    weave = checker * warp + (1.0 - checker) * weft

    # Diagonal wrapped bandage overlap seams & creased folds
    band_phase = (vw * 3.5 + uw * 0.65) % 1.0
    lap_seam = np.exp(-(((band_phase - 0.08) / 0.032) ** 2)).astype(np.float32)
    lap_lip = np.exp(-(((band_phase - 0.13) / 0.045) ** 2)).astype(np.float32)

    # Warm olive-tan sun-bleached primitive linen matching survivor tunic
    albedo = _lerp_rgb(
        (0.365, 0.345, 0.245),
        (0.555, 0.510, 0.375),
        np.clip(n_macro * 0.55 + n_slub * 0.25 + weave * 0.20, 0.0, 1.0),
    )
    albedo *= (0.86 + 0.24 * weave)[..., None]
    # Dark crevice AO underneath each overlapping wrap fold
    albedo = _mix_rgb(albedo, (0.145, 0.132, 0.095), lap_seam * 0.58)
    # Sweat, sand & earthy jungle grime along edges
    grime = _smoothstep(0.58, 0.86, n_stain * 0.72 + n_macro * 0.28) * 0.40
    albedo = _mix_rgb(albedo, (0.21, 0.17, 0.12), grime)

    rough = np.clip(0.88 - weave * 0.05 + lap_seam * 0.06 + (n_slub - 0.5) * 0.06, 0.78, 0.97).astype(np.float32)
    bump = np.clip(0.42 + weave * 0.30 + lap_lip * 0.22 - lap_seam * 0.32 + (n_slub - 0.5) * 0.12, 0.0, 1.0).astype(np.float32)
    return np.clip(albedo, 0.0, 1.0).astype(np.float32), rough[::2, ::2].copy(), bump


def gen_rawhide_bracer_maps(size: int = 1024, seed: int = 751) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """1024px stitched dark-brown weathered rawhide wrist bracer with leather grain & saddle stitches."""
    yv, xv = np.mgrid[0:size, 0:size].astype(np.float32) / float(size)
    n_macro = _gen_fbm(size, seed, octaves=4, base_freq=5)
    n_grain = _gen_fbm(size, seed + 1, octaves=4, base_freq=38)
    f1_peb, edge_peb = _gen_worley(size, seed + 2, cells=28)
    n_scratch = _gen_aniso_fbm(size, seed + 3, freq_y=34, freq_x=5, octaves=3)

    # Saddle-stitch border rows near top & bottom cuff margins (v ~ 0.12 & v ~ 0.88)
    stitch_row_a = np.exp(-(((yv - 0.12) / 0.011) ** 2)).astype(np.float32)
    stitch_row_b = np.exp(-(((yv - 0.88) / 0.011) ** 2)).astype(np.float32)
    dash = (np.sin(xv * 74.0 * math.pi) > 0.15).astype(np.float32)
    stitches = np.clip((stitch_row_a + stitch_row_b) * dash, 0.0, 1.0)
    groove = np.clip(
        np.exp(-(((yv - 0.09) / 0.014) ** 2)) + np.exp(-(((yv - 0.91) / 0.014) ** 2)),
        0.0,
        1.0,
    ).astype(np.float32)

    # Rich oiled dark-brown rawhide with lighter worn saddle-tan pull-up creases
    pebble = np.clip((1.0 - f1_peb) * 0.58 + n_grain * 0.42, 0.0, 1.0)
    albedo = _lerp_rgb(
        (0.155, 0.095, 0.058),
        (0.320, 0.195, 0.115),
        np.clip(n_macro * 0.58 + pebble * 0.42, 0.0, 1.0),
    )
    # Pale sinew saddle-stitch thread
    albedo = _mix_rgb(albedo, (0.64, 0.54, 0.39), stitches * 0.86)
    albedo = _mix_rgb(albedo, (0.075, 0.045, 0.028), groove * 0.62)
    # Edge wear & brush scratches
    scuff = _smoothstep(0.68, 0.89, n_scratch * 0.65 + n_macro * 0.35) * 0.34
    albedo = _mix_rgb(albedo, (0.44, 0.31, 0.19), scuff)

    rough = np.clip(
        0.64 - pebble * 0.10 + groove * 0.16 + stitches * 0.18 - scuff * 0.08,
        0.46,
        0.90,
    ).astype(np.float32)
    bump = np.clip(
        0.46 + pebble * 0.24 - (1.0 - edge_peb) * 0.12 - groove * 0.26 + stitches * 0.30 - scuff * 0.10,
        0.0,
        1.0,
    ).astype(np.float32)
    return np.clip(albedo, 0.0, 1.0).astype(np.float32), rough[::2, ::2].copy(), bump


def gen_gunmetal_bezel_maps(size: int = 512, seed: int = 769) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """512px machined alien brushed gunmetal-titanium Specimen Implant bezel."""
    yv, xv = np.mgrid[0:size, 0:size].astype(np.float32) / float(size)
    n_brush = _gen_aniso_fbm(size, seed, freq_y=64, freq_x=6, octaves=3)
    n_wear = _gen_fbm(size, seed + 1, octaves=4, base_freq=8)
    etch = np.exp(-(((np.abs(xv - 0.5) - 0.28) / 0.015) ** 2)).astype(np.float32) * (
        0.5 + 0.5 * np.sin(yv * 32.0 * math.pi)
    )

    albedo = _lerp_rgb((0.16, 0.20, 0.25), (0.34, 0.40, 0.47), np.clip(n_brush * 0.62 + n_wear * 0.38, 0.0, 1.0))
    edge_shine = _smoothstep(0.66, 0.88, n_wear) * 0.38
    albedo = _mix_rgb(albedo, (0.62, 0.70, 0.78), edge_shine)
    albedo = _mix_rgb(albedo, (0.08, 0.11, 0.14), etch * 0.55)

    rough = np.clip(0.34 + (n_wear - 0.5) * 0.14 - edge_shine * 0.12 + etch * 0.18, 0.18, 0.58).astype(np.float32)
    metallic = np.clip(0.84 + edge_shine * 0.12 - etch * 0.20, 0.55, 0.96).astype(np.float32)
    bump = np.clip(0.50 + (n_brush - 0.5) * 0.24 - etch * 0.34, 0.0, 1.0).astype(np.float32)
    return np.clip(albedo, 0.0, 1.0).astype(np.float32), rough, metallic, bump


def gen_codex_crystal_maps(size: int = 512, seed: int = 787) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """512px glowing cyan holographic Specimen Implant diamond crystal."""
    yv, xv = np.mgrid[0:size, 0:size].astype(np.float32) / float(size)
    n_facet = _gen_fbm(size, seed, octaves=3, base_freq=8)
    dist_c = np.sqrt((xv - 0.5) ** 2 + (yv - 0.5) ** 2) * 2.0
    core = np.clip(1.0 - dist_c * 0.85, 0.0, 1.0)
    circuit = np.exp(-(((np.abs(xv - 0.5) - 0.12) / 0.018) ** 2)).astype(np.float32) * _smoothstep(0.15, 0.85, core)

    albedo = _lerp_rgb((0.12, 0.74, 0.94), (0.76, 0.98, 1.0), np.clip(core * 0.75 + n_facet * 0.25, 0.0, 1.0))
    albedo = _mix_rgb(albedo, (0.95, 1.0, 1.0), circuit * 0.70)
    emissive = np.clip(albedo * (0.72 + 0.48 * core[..., None]), 0.0, 1.0).astype(np.float32)
    bump = np.clip(0.50 + (n_facet - 0.5) * 0.18 + circuit * 0.16, 0.0, 1.0).astype(np.float32)
    return np.clip(albedo, 0.0, 1.0).astype(np.float32), emissive, bump


# ---------------------------------------------------------------------------
# UV & BMesh Sculpting Primitives
# ---------------------------------------------------------------------------


def _apply_box_uvs(bm: bmesh.types.BMesh, scale: float = 6.0) -> None:
    bm.normal_update()
    uv_layer = bm.loops.layers.uv.verify()
    s = float(scale)
    for face in bm.faces:
        n = face.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        if az >= ax and az >= ay:
            for loop in face.loops:
                loop[uv_layer].uv = (loop.vert.co.x * s, loop.vert.co.y * s)
        elif ax >= ay:
            for loop in face.loops:
                loop[uv_layer].uv = (loop.vert.co.y * s, loop.vert.co.z * s)
        else:
            for loop in face.loops:
                loop[uv_layer].uv = (loop.vert.co.x * s, loop.vert.co.z * s)


def _apply_aligned_cylindrical_uvs(
    bm: bmesh.types.BMesh,
    p0: Vector,
    p1: Vector,
    *,
    scale_u: float = 1.0,
    scale_v: float = 1.0,
    up_hint: Vector = Vector((0.0, 0.0, 1.0)),
) -> None:
    if not bm.verts:
        return
    delta = p1 - p0
    length = delta.length
    if length < 1e-6:
        _apply_box_uvs(bm, scale=max(scale_u, scale_v) * 4.0)
        return
    z_axis = delta / length
    x_proj = up_hint - z_axis * up_hint.dot(z_axis)
    if x_proj.length < 1e-5:
        alt = Vector((1.0, 0.0, 0.0)) if abs(z_axis.x) < 0.9 else Vector((0.0, 1.0, 0.0))
        x_proj = alt - z_axis * alt.dot(z_axis)
    x_axis = x_proj.normalized()
    y_axis = z_axis.cross(x_axis).normalized()

    uv_layer = bm.loops.layers.uv.verify()
    inv_two_pi = 1.0 / (2.0 * math.pi)
    half_u = 0.5 * abs(scale_u)
    for face in bm.faces:
        coords: list[tuple[float, float]] = []
        for loop in face.loops:
            rel = loop.vert.co - p0
            lx = rel.dot(x_axis)
            ly = rel.dot(y_axis)
            lz = rel.dot(z_axis) / length
            u = (math.atan2(ly, lx) * inv_two_pi + 0.5) * scale_u
            v = lz * scale_v
            coords.append((u, v))
        if len(coords) >= 3 and half_u > 1e-6:
            us = [c[0] for c in coords]
            if max(us) - min(us) > half_u:
                mid_u = 0.5 * (max(us) + min(us))
                coords = [(u + scale_u if u < mid_u else u, v) for u, v in coords]
        for loop, uv in zip(face.loops, coords):
            loop[uv_layer].uv = uv


def _merge_tmp(bm: bmesh.types.BMesh, tmp: bmesh.types.BMesh) -> None:
    tmp.verts.index_update()
    vmap = {v.index: bm.verts.new(v.co) for v in tmp.verts}
    for f in tmp.faces:
        try:
            bm.faces.new([vmap[v.index] for v in f.verts])
        except ValueError:
            pass
    tmp.free()


class MultiMatBuilder:
    """Collects UV-mapped organic sub-meshes and builds a smooth-shaded Blender Mesh Object."""

    def __init__(self) -> None:
        self.bm: bmesh.types.BMesh = bmesh.new()
        self.materials: list[Any] = []
        self._mat_map: dict[int, int] = {}

    def mat_index(self, mat: Any) -> int:
        key = id(mat)
        idx = self._mat_map.get(key)
        if idx is None:
            idx = len(self.materials)
            self.materials.append(mat)
            self._mat_map[key] = idx
        return idx

    def merge(
        self,
        tmp: bmesh.types.BMesh,
        mat: Any,
        *,
        smooth: bool = True,
        fallback_uv_scale: float = 6.5,
    ) -> None:
        bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
        if tmp.loops.layers.uv.active is None:
            _apply_box_uvs(tmp, scale=fallback_uv_scale)
        src_uv = tmp.loops.layers.uv.active
        dst_uv = self.bm.loops.layers.uv.verify()
        m_idx = self.mat_index(mat)
        tmp.verts.index_update()
        vmap = {v.index: self.bm.verts.new(v.co) for v in tmp.verts}
        for f in tmp.faces:
            try:
                nf = self.bm.faces.new([vmap[v.index] for v in f.verts])
                nf.material_index = m_idx
                nf.smooth = smooth
                if src_uv is not None:
                    for sl, dl in zip(f.loops, nf.loops):
                        dl[dst_uv].uv = sl[src_uv].uv.copy()
            except ValueError:
                pass
        tmp.free()

    def build_object(
        self,
        bpy: Any,
        name: str,
        *,
        location: tuple[float, float, float] = (0.0, 0.0, 0.0),
        sharp_angle_deg: float | None = 58.0,
    ) -> Any:
        if sharp_angle_deg is not None:
            thresh = math.radians(sharp_angle_deg)
            sharp_edges = [
                e for e in self.bm.edges if len(e.link_faces) == 2 and e.calc_face_angle(0.0) > thresh
            ]
            if sharp_edges:
                bmesh.ops.split_edges(self.bm, edges=sharp_edges)
        mesh = bpy.data.meshes.new(name)
        self.bm.to_mesh(mesh)
        self.bm.free()
        for mat in self.materials:
            mesh.materials.append(mat)
        if len(mesh.polygons) > 0:
            mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
        mesh.update()
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        obj.location = Vector(location)
        return obj


def _add_swept_tube(
    bm: bmesh.types.BMesh,
    points: list[Vector],
    radii: list[float],
    *,
    segments: int = 14,
    aspect: float = 0.88,
    up_hint: Vector = Vector((0.0, 0.0, 1.0)),
    sculpt_fn: Any = None,
    cap_start: bool = True,
    cap_end: bool = True,
    round_end: bool = False,
) -> None:
    """Parallel-transport swept elliptical organic limb/finger/wrap with optional anatomical shaping."""
    if len(points) < 2:
        return
    tangents: list[Vector] = []
    n_pts = len(points)
    for i in range(n_pts):
        if i == 0:
            t = points[1] - points[0]
        elif i == n_pts - 1:
            t = points[-1] - points[-2]
        else:
            t = points[i + 1] - points[i - 1]
        tangents.append(t.normalized() if t.length > 1e-6 else Vector((0.0, -1.0, 0.0)))

    # Establish consistent anatomical frame: normal ~= up_hint projected perpendicular to tangent
    ref = up_hint.copy()
    if abs(tangents[0].dot(ref)) > 0.92:
        ref = Vector((1.0, 0.0, 0.0))
    n_vec = (ref - tangents[0] * ref.dot(tangents[0])).normalized()

    tmp = bmesh.new()
    rings: list[list[bmesh.types.BMVert]] = []
    last_n = n_vec
    last_b = tangents[0].cross(n_vec).normalized()

    for i, (pt, rad) in enumerate(zip(points, radii)):
        t = tangents[i]
        if i > 0:
            q = tangents[i - 1].rotation_difference(t)
            n_vec = (q @ n_vec).normalized()
        n_vec = (n_vec - t * n_vec.dot(t)).normalized()
        b_vec = t.cross(n_vec).normalized()
        last_n, last_b = n_vec, b_vec
        frac = i / max(1, n_pts - 1)
        r = max(rad, 1e-5)
        ring: list[bmesh.types.BMVert] = []
        for s in range(segments):
            ang = (math.tau * s) / segments
            ca = math.cos(ang)  # +1 along dorsal/up normal
            sa = math.sin(ang)  # +1 along lateral binormal
            rx = r * aspect
            ry = r
            if sculpt_fn is not None:
                mul_n, mul_b = sculpt_fn(frac, ang)
                rx *= mul_n
                ry *= mul_b
            offset = n_vec * (ca * rx) + b_vec * (sa * ry)
            ring.append(tmp.verts.new(pt + offset))
        rings.append(ring)

    # Optional smooth rounded dome cap for organic fingertips
    if round_end and len(rings) >= 2:
        tip_t = tangents[-1]
        tip_p = points[-1]
        tip_r = radii[-1]
        dome_ring: list[bmesh.types.BMVert] = []
        for s in range(segments):
            ang = (math.tau * s) / segments
            offset = last_n * (math.cos(ang) * tip_r * aspect * 0.58) + last_b * (math.sin(ang) * tip_r * 0.58)
            dome_ring.append(tmp.verts.new(tip_p + tip_t * (tip_r * 0.62) + offset))
        rings.append(dome_ring)
        tip_center = tmp.verts.new(tip_p + tip_t * (tip_r * 0.96))
        cap_end = False
    else:
        tip_center = None

    for k in range(len(rings) - 1):
        ra = rings[k]
        rb = rings[k + 1]
        for s in range(segments):
            ns = (s + 1) % segments
            try:
                tmp.faces.new((ra[s], ra[ns], rb[ns], rb[s]))
            except ValueError:
                pass

    if tip_center is not None:
        last_ring = rings[-1]
        for s in range(segments):
            ns = (s + 1) % segments
            try:
                tmp.faces.new((last_ring[s], last_ring[ns], tip_center))
            except ValueError:
                pass

    if cap_start:
        c0 = tmp.verts.new(points[0])
        r0 = rings[0]
        for s in range(segments):
            ns = (s + 1) % segments
            try:
                tmp.faces.new((r0[ns], r0[s], c0))
            except ValueError:
                pass
    if cap_end:
        c1 = tmp.verts.new(points[-1])
        r1 = rings[-1]
        for s in range(segments):
            ns = (s + 1) % segments
            try:
                tmp.faces.new((r1[s], r1[ns], c1))
            except ValueError:
                pass

    _merge_tmp(bm, tmp)


def _add_organic_palm(
    bm: bmesh.types.BMesh,
    center_b: tuple[float, float, float],
    rot_b: tuple[float, float, float],
    width: float,
    length: float,
    thickness: float,
    *,
    thumb_side_sign: float,
    knuckle_arch: float = 0.008,
) -> None:
    """Lofted anatomical palm with palmar cup, thenar mound, dorsal extensor tendons & MCP knuckle domes.

    Constructed in local palm coordinates (X=across palm, Y=wrist->knuckles, Z=palmar->dorsal),
    then rotated & positioned in Babylon space and converted via b2bl.
    """
    n_u = 14
    n_v = 6
    rot_mat = Euler(rot_b, "YXZ").to_matrix()
    center_v = Vector(center_b)

    tmp = bmesh.new()
    rings: list[list[bmesh.types.BMVert]] = []

    # v goes from 0.0 (wrist base) to 1.0 (knuckle ridge)
    v_fracs = [0.0, 0.16, 0.40, 0.66, 0.88, 1.0]
    for vi, vf in enumerate(v_fracs):
        # Taper smoothly from sturdy carpal wrist to wide metacarpal knuckles (zero wrist pinch)
        w_scale = 0.84 + 0.24 * math.sin(min(1.0, vf * 1.08) * math.pi * 0.5)
        if vi == n_v - 1:
            w_scale *= 0.93
        t_scale = 0.94 + 0.18 * math.sin(vf * math.pi)
        if vi == n_v - 1:
            t_scale *= 0.78

        half_w = 0.5 * width * w_scale
        half_t = 0.5 * thickness * t_scale
        local_y = (vf - 0.5) * length

        ring: list[bmesh.types.BMVert] = []
        for si in range(n_u):
            ang = (math.tau * si) / n_u
            cx = math.cos(ang)  # across width (-1..+1)
            cz = math.sin(ang)  # +1 dorsal (back of hand), -1 palmar (inside palm)

            # Soft squircle cross-section for realistic palm silhouette
            sx = math.copysign(abs(cx) ** 0.82, cx) * half_w
            sz = math.copysign(abs(cz) ** 0.88, cz) * half_t

            # Natural transverse palmar arch (dorsal side gently convex, palmar side subtly cupped)
            arch = knuckle_arch * (1.0 - cx * cx) * (0.4 + 0.6 * vf)
            sz += arch

            # Fleshy thenar muscle pad at thumb base (vf ~ 0.15..0.55, palmar side, thumb_side_sign)
            thenar_x = math.exp(-(((cx - thumb_side_sign * 0.62) / 0.42) ** 2))
            thenar_v = math.exp(-(((vf - 0.34) / 0.26) ** 2))
            if cz < 0.2:
                sz -= 0.011 * thenar_x * thenar_v * max(0.0, 0.2 - cz)

            # Hypothenar heel pad on pinky side
            hypo_x = math.exp(-(((cx + thumb_side_sign * 0.68) / 0.36) ** 2))
            hypo_v = math.exp(-(((vf - 0.30) / 0.28) ** 2))
            if cz < 0.2:
                sz -= 0.006 * hypo_x * hypo_v * max(0.0, 0.2 - cz)

            # 4 raised dorsal MCP knuckle domes near vf ~ 0.85..0.95
            if cz > 0.25 and vf > 0.65:
                knuckle_wave = 0.5 + 0.5 * math.cos((cx * 3.5) * math.pi)
                k_env = math.exp(-(((vf - 0.88) / 0.16) ** 2))
                sz += 0.0042 * knuckle_wave * k_env * cz

            # Subtle dorsal extensor tendon ridges mid-palm
            if cz > 0.35 and 0.2 < vf < 0.82:
                tendon = 0.5 + 0.5 * math.cos((cx * 3.5) * math.pi)
                sz += 0.0018 * tendon * math.sin(vf * math.pi) * cz

            # Transform local Babylon palm coord (sx, sz_up, local_y_fwd) -> world Babylon -> Blender
            local_bab = Vector((sx, sz, local_y))
            world_bab = center_v + (rot_mat @ local_bab)
            ring.append(tmp.verts.new(b2bl_v((world_bab.x, world_bab.y, world_bab.z))))
        rings.append(ring)

    for k in range(len(rings) - 1):
        ra = rings[k]
        rb = rings[k + 1]
        for s in range(n_u):
            ns = (s + 1) % n_u
            try:
                tmp.faces.new((ra[s], ra[ns], rb[ns], rb[s]))
            except ValueError:
                pass

    # Cap wrist and knuckle ends with smooth center dome
    wrist_c_bab = center_v + (rot_mat @ Vector((0.0, 0.0, -0.54 * length)))
    knuck_c_bab = center_v + (rot_mat @ Vector((0.0, 0.002, 0.55 * length)))
    v_w = tmp.verts.new(b2bl_v((wrist_c_bab.x, wrist_c_bab.y, wrist_c_bab.z)))
    v_k = tmp.verts.new(b2bl_v((knuck_c_bab.x, knuck_c_bab.y, knuck_c_bab.z)))
    for s in range(n_u):
        ns = (s + 1) % n_u
        try:
            tmp.faces.new((rings[0][ns], rings[0][s], v_w))
            tmp.faces.new((rings[-1][s], rings[-1][ns], v_k))
        except ValueError:
            pass

    _merge_tmp(bm, tmp)


def _add_articulated_finger(
    bm_skin: bmesh.types.BMesh,
    bm_nail: bmesh.types.BMesh,
    joints_bab: list[tuple[float, float, float]],
    base_radius: float,
    *,
    dorsal_hint_bab: tuple[float, float, float],
    segments: int = 10,
) -> None:
    """Build a 3-phalanx articulated finger with PIP/DIP knuckle ridges, tapered pad & curved fingernail."""
    j_bl = [b2bl_v(p) for p in joints_bab]
    if len(j_bl) < 3:
        return

    # Densify along phalanges so knuckle joint swellings & nail-bed taper read cleanly
    pts: list[Vector] = []
    rads: list[float] = []
    n_seg = len(j_bl) - 1
    for i in range(n_seg):
        a, b = j_bl[i], j_bl[i + 1]
        r_a = base_radius * (1.0 - 0.14 * i)
        r_b = base_radius * (1.0 - 0.14 * (i + 1))
        if i == 0:
            pts.append(a)
            rads.append(r_a * 1.06)  # MCP knuckle base flare
        # Mid-phalanx slight waist
        pts.append(a.lerp(b, 0.52))
        rads.append(0.5 * (r_a + r_b) * 0.93)
        # Joint (PIP / DIP) slight anatomical bone bulge, or tip pad
        pts.append(b)
        if i < n_seg - 1:
            rads.append(r_b * 1.05)
        else:
            rads.append(r_b * 0.86)

    up_bl = b2bl_v(dorsal_hint_bab)
    if up_bl.length < 1e-5:
        up_bl = Vector((0.0, 0.0, 1.0))
    else:
        up_bl.normalize()

    _add_swept_tube(
        bm_skin,
        pts,
        rads,
        segments=segments,
        aspect=0.88,
        up_hint=up_bl,
        cap_start=True,
        cap_end=False,
        round_end=True,
    )

    # Curved dorsal keratin fingernail plate seated cleanly into the distal phalanx
    p_dip = j_bl[-2]
    p_tip = j_bl[-1]
    t_dir = (p_tip - p_dip)
    seg_len = t_dir.length
    if seg_len > 1e-4:
        t_dir /= seg_len
        n_dir = up_bl - t_dir * up_bl.dot(t_dir)
        if n_dir.length < 1e-5:
            n_dir = Vector((0.0, 0.0, 1.0)) - t_dir * t_dir.z
        n_dir.normalize()
        b_dir = t_dir.cross(n_dir).normalized()

        tip_r = rads[-1]
        nail_len = min(seg_len * 0.74, tip_r * 1.75)
        nail_w = tip_r * 0.78
        nail_start = p_tip - t_dir * (nail_len * 0.72)

        tmp_n = bmesh.new()
        uv_layer = tmp_n.loops.layers.uv.verify()
        cols = 5
        rows = 4
        grid: list[list[bmesh.types.BMVert]] = []
        for ri in range(rows):
            vf = ri / float(rows - 1)
            w_env = math.sin(max(0.08, min(0.96, 0.15 + vf * 0.82)) * math.pi)
            row_v: list[bmesh.types.BMVert] = []
            for ci in range(cols):
                uf = (ci / float(cols - 1)) * 2.0 - 1.0  # -1..+1
                curve_drop = (uf * uf) * tip_r * 0.26
                lift = tip_r * 0.88 + 0.0009 * math.sin(vf * math.pi) - curve_drop
                co = nail_start + t_dir * (vf * nail_len) + b_dir * (uf * nail_w * w_env) + n_dir * lift
                row_v.append(tmp_n.verts.new(co))
            grid.append(row_v)
        for ri in range(rows - 1):
            for ci in range(cols - 1):
                f = tmp_n.faces.new((grid[ri][ci], grid[ri][ci + 1], grid[ri + 1][ci + 1], grid[ri + 1][ci]))
                u0, u1 = ci / float(cols - 1), (ci + 1) / float(cols - 1)
                v0, v1 = ri / float(rows - 1), (ri + 1) / float(rows - 1)
                for loop, uv in zip(f.loops, ((u0, v0), (u1, v0), (u1, v1), (u0, v1))):
                    loop[uv_layer].uv = uv
        bmesh.ops.recalc_face_normals(tmp_n, faces=tmp_n.faces)
        # Ensure normals point dorsally (outward along n_dir)
        if tmp_n.faces and tmp_n.faces[0].normal.dot(n_dir) < 0.0:
            bmesh.ops.reverse_faces(tmp_n, faces=tmp_n.faces)
        _merge_tmp(bm_nail, tmp_n)


def _forearm_sculpt(frac: float, ang: float) -> tuple[float, float]:
    """Anatomical forearm musculature: brachioradialis belly near elbow, oval ulna/radius wrist."""
    # frac=0 elbow end -> frac=1 wrist end
    muscle = 0.055 * math.sin(frac * math.pi) * math.cos(ang - 0.6)
    ulna_ridge = 0.032 * math.sin(frac * math.pi * 0.9) * math.cos(2.0 * ang)
    return (1.0 + muscle - ulna_ridge * 0.5, 1.0 + muscle * 0.8 + ulna_ridge)


def _wrap_band_sculpt(frac: float, ang: float, seed: float) -> tuple[float, float]:
    """3D organic cloth wrap fold ripples & beveled cuff lip."""
    edge_lip = 0.045 * math.sin(frac * math.pi)
    ripple = 0.028 * math.sin(ang * 3.0 + frac * 8.0 + seed) + 0.016 * math.cos(ang * 5.0 - seed)
    return (1.0 + edge_lip + ripple, 1.0 + edge_lip + ripple * 0.85)


# ---------------------------------------------------------------------------
# Hand 1: SurvivorHandLeft + Child CodexCrystal
# ---------------------------------------------------------------------------


def _build_left_hand_and_codex(
    bpy: Any,
    mats: dict[str, Any],
    *,
    location: tuple[float, float, float],
) -> tuple[Any, Any]:
    """Sculpted left forearm, overlapping linen wraps, 5-digit survivalist hand & Specimen Implant."""
    bm_skin = bmesh.new()
    bm_nail = bmesh.new()
    bm_cloth = bmesh.new()
    bm_leather = bmesh.new()
    bm_bezel = bmesh.new()

    # Forearm centerline matching entities3d.ts leftArmPivot:
    # dir_bab = (+0.218, +0.122, +0.968), passing through (0, 0, 0)
    axis_bab = Vector((0.218, 0.122, 0.968)).normalized()

    def arm_pt(s: float, off_x: float = 0.0, off_y: float = 0.0) -> Vector:
        p = axis_bab * s + Vector((off_x, off_y, 0.0))
        return b2bl_v((p.x, p.y, p.z))

    # 1. Sculpted anatomical left forearm (elbow s=-0.245 to carpal wrist s=+0.228)
    arm_ss = [-0.245, -0.190, -0.135, -0.075, -0.015, 0.045, 0.105, 0.155, 0.198, 0.228]
    arm_rs = [0.056, 0.058, 0.056, 0.052, 0.048, 0.044, 0.041, 0.039, 0.0375, 0.0365]
    forearm_pts = [arm_pt(s) for s in arm_ss]
    _add_swept_tube(
        bm_skin,
        forearm_pts,
        arm_rs,
        segments=18,
        aspect=0.86,
        up_hint=b2bl_v((0.0, 1.0, 0.0)),
        sculpt_fn=_forearm_sculpt,
        cap_start=True,
        cap_end=True,
    )

    # 2. Overlapping olive-tan linen cloth wrist wraps (3 distinct angled bandage bands)
    wrap_bands = [
        (-0.042, 0.008, 0.0520, 0.0495, 0.4),
        (0.002, 0.050, 0.0495, 0.0472, 2.1),
        (0.044, 0.088, 0.0475, 0.0455, 3.8),
    ]
    for s0, s1, r0, r1, wseed in wrap_bands:
        pts_w = [arm_pt(s0 + (s1 - s0) * (k / 4.0)) for k in range(5)]
        rads_w = [
            r0 * 0.96,
            r0 * 1.02,
            0.5 * (r0 + r1) * 1.03,
            r1 * 1.02,
            r1 * 0.96,
        ]
        _add_swept_tube(
            bm_cloth,
            pts_w,
            rads_w,
            segments=16,
            aspect=0.87,
            up_hint=b2bl_v((0.0, 1.0, 0.0)),
            sculpt_fn=lambda f, a, sd=wseed: _wrap_band_sculpt(f, a, sd),
            cap_start=True,
            cap_end=True,
        )

    # Rawhide tie cord securing upper edge of linen wrap (around s=+0.088..+0.114)
    cord_pts = [arm_pt(0.084 + 0.0075 * k) for k in range(5)]
    cord_rads = [0.0450, 0.0472, 0.0468, 0.0470, 0.0445]
    _add_swept_tube(
        bm_leather,
        cord_pts,
        cord_rads,
        segments=16,
        aspect=0.87,
        up_hint=b2bl_v((0.0, 1.0, 0.0)),
        cap_start=True,
        cap_end=True,
    )

    # 3. Sculpted Left Palm (Babylon center (+0.052, +0.028, +0.238))
    _add_organic_palm(
        bm_skin,
        center_b=(0.052, 0.028, 0.236),
        rot_b=(0.14, 0.22, -0.18),
        width=0.092,
        length=0.098,
        thickness=0.040,
        thumb_side_sign=+1.0,  # Thumb on +X (inner/screen-center) side of left hand!
        knuckle_arch=0.007,
    )

    # 4. 4 Individually Articulated Left Fingers (index on +X -> pinky on -X, natural athletic semi-curl)
    left_fingers_spec = [
        # (x_offset, y_base, len_scale, curl_extra, radius)
        (+0.030, +0.004, 0.94, 0.02, 0.0114),  # Index
        (+0.010, +0.006, 1.00, 0.08, 0.0116),  # Middle
        (-0.011, +0.003, 0.92, 0.14, 0.0108),  # Ring
        (-0.030, -0.003, 0.78, 0.20, 0.0096),  # Pinky
    ]
    for fx, fy, lscale, curl, frad in left_fingers_spec:
        # Start j0 solidly embedded in MCP knuckle pad so digits blend seamlessly into palm
        j0 = (0.055 + fx, 0.030 + fy, 0.268)
        j1 = (0.060 + fx * 1.02, 0.025 + fy - 0.005 * curl, 0.268 + 0.032 * lscale)
        j2 = (0.060 + fx * 1.00, 0.006 + fy - 0.012 * curl, 0.268 + 0.044 * lscale - 0.010 * curl)
        j3 = (0.057 + fx * 0.95, -0.012 + fy - 0.010 * curl, 0.268 + 0.034 * lscale - 0.016 * curl)
        _add_articulated_finger(
            bm_skin,
            bm_nail,
            [j0, j1, j2, j3],
            frad,
            dorsal_hint_bab=(0.0, 0.55, 0.84),
            segments=10,
        )

    # Opposable Left Thumb (inner +X side, fuller muscular thumb curving naturally forward)
    _add_articulated_finger(
        bm_skin,
        bm_nail,
        [
            (0.076, 0.022, 0.218),
            (0.095, 0.024, 0.248),
            (0.098, 0.017, 0.274),
            (0.090, 0.010, 0.292),
        ],
        0.0128,
        dorsal_hint_bab=(0.65, 0.65, 0.35),
        segments=10,
    )

    # 5. Dermal-Flush Machined Brushed Gunmetal Specimen Implant Bezel on Inner-Top Left Wrist
    #    Forearm center at z_B=0.152 is (+0.034, +0.019, +0.152) with r_n ~ 0.034m;
    #    seating bezel cleanly on the top-inner skin surface (+0.048, +0.050, +0.152) makes
    #    the recessed gunmetal socket & glowing cyan CodexCrystal unmistakably visible!
    codex_pos_bab = Vector((0.048, 0.050, 0.152))
    codex_pos_bl = b2bl_v((codex_pos_bab.x, codex_pos_bab.y, codex_pos_bab.z))
    # Compute surface frame on top-inner left wrist:
    # u_dir = along forearm (+Z_bab), n_dir = outward wrist normal (+Y_bab tilted toward +X_bab)
    t_arm_bl = b2bl_v((axis_bab.x, axis_bab.y, axis_bab.z)).normalized()
    n_wrist_bl = b2bl_v((0.40, 0.91, -0.10))
    n_wrist_bl = (n_wrist_bl - t_arm_bl * n_wrist_bl.dot(t_arm_bl)).normalized()
    w_side_bl = t_arm_bl.cross(n_wrist_bl).normalized()
    codex_rot = Matrix((w_side_bl, t_arm_bl, n_wrist_bl)).transposed().to_4x4()
    codex_xform = Matrix.Translation(codex_pos_bl) @ codex_rot

    def _add_diamond_ring(
        bm: bmesh.types.BMesh,
        rx_bot: float,
        ry_bot: float,
        rx_top: float,
        ry_top: float,
        z_bot: float,
        z_top: float,
        *,
        inner_rx: float | None = None,
        inner_ry: float | None = None,
    ) -> None:
        """Octagonal-chamfered ARK Specimen Implant diamond bezel socket."""
        profile = [
            (0.0, 1.0),
            (0.46, 0.56),
            (1.0, 0.0),
            (0.46, -0.56),
            (0.0, -1.0),
            (-0.46, -0.56),
            (-1.0, 0.0),
            (-0.46, 0.56),
        ]
        tmp = bmesh.new()
        n = len(profile)
        ob = [tmp.verts.new(Vector((px * rx_bot, py * ry_bot, z_bot))) for px, py in profile]
        ot = [tmp.verts.new(Vector((px * rx_top, py * ry_top, z_top))) for px, py in profile]
        for i in range(n):
            ni = (i + 1) % n
            tmp.faces.new((ob[i], ob[ni], ot[ni], ot[i]))
        if inner_rx is not None and inner_ry is not None:
            it = [tmp.verts.new(Vector((px * inner_rx, py * inner_ry, z_top - 0.0014))) for px, py in profile]
            ib = [tmp.verts.new(Vector((px * inner_rx * 0.90, py * inner_ry * 0.90, z_bot + 0.002))) for px, py in profile]
            for i in range(n):
                ni = (i + 1) % n
                tmp.faces.new((ot[i], ot[ni], it[ni], it[i]))
                tmp.faces.new((it[i], it[ni], ib[ni], ib[i]))
            tmp.faces.new(list(reversed(ib)))
            tmp.faces.new(list(reversed(ob)))
        else:
            tmp.faces.new(ot)
            tmp.faces.new(list(reversed(ob)))
        bmesh.ops.transform(tmp, matrix=codex_xform, verts=tmp.verts)
        _merge_tmp(bm, tmp)

    # Outer dermal-recessed gunmetal flange + inner recessed chamfered bezel rim
    _add_diamond_ring(
        bm_bezel,
        rx_bot=0.027,
        ry_bot=0.048,
        rx_top=0.023,
        ry_top=0.042,
        z_bot=-0.0075,
        z_top=0.0038,
        inner_rx=0.0170,
        inner_ry=0.032,
    )
    # 4 corner micro-fastener studs around bezel collar
    for sx, sy in ((0.012, 0.023), (-0.012, 0.023), (0.012, -0.023), (-0.012, -0.023)):
        stud = bmesh.new()
        bmesh.ops.create_icosphere(stud, subdivisions=1, radius=0.0023)
        bmesh.ops.transform(
            stud,
            matrix=codex_xform @ Matrix.Translation(Vector((sx, sy, 0.0038))) @ Matrix.Diagonal((1.0, 1.0, 0.55, 1.0)),
            verts=stud.verts,
        )
        _merge_tmp(bm_bezel, stud)

    # Apply UV projections
    _apply_aligned_cylindrical_uvs(bm_skin, arm_pt(-0.245), arm_pt(0.305), scale_u=1.6, scale_v=1.8)
    _apply_aligned_cylindrical_uvs(bm_cloth, arm_pt(-0.045), arm_pt(0.095), scale_u=1.8, scale_v=1.2)
    _apply_aligned_cylindrical_uvs(bm_leather, arm_pt(0.080), arm_pt(0.118), scale_u=2.2, scale_v=0.8)
    _apply_box_uvs(bm_bezel, scale=14.0)

    builder = MultiMatBuilder()
    builder.merge(bm_skin, mats["skin"], smooth=True)
    builder.merge(bm_nail, mats["nail"], smooth=True)
    builder.merge(bm_cloth, mats["cloth"], smooth=True)
    builder.merge(bm_leather, mats["leather"], smooth=True)
    builder.merge(bm_bezel, mats["bezel"], smooth=True)
    left_obj = builder.build_object(bpy, "SurvivorHandLeft", location=location, sharp_angle_deg=56.0)

    # 6. Separate Child Mesh `CodexCrystal` (faceted glowing cyan Specimen Implant diamond)
    #    Parented directly to SurvivorHandLeft with local origin at diamond center so runtime
    #    pulses its scale smoothly without drifting off the wrist bezel!
    bm_cry = bmesh.new()
    # Faceted double-bevel elongated diamond crystal proud of gunmetal socket
    ring_base = [
        bm_cry.verts.new(Vector((0.0, 0.0315, -0.0010))),
        bm_cry.verts.new(Vector((0.0086, 0.0172, -0.0010))),
        bm_cry.verts.new(Vector((0.0165, 0.0, -0.0010))),
        bm_cry.verts.new(Vector((0.0086, -0.0172, -0.0010))),
        bm_cry.verts.new(Vector((0.0, -0.0315, -0.0010))),
        bm_cry.verts.new(Vector((-0.0086, -0.0172, -0.0010))),
        bm_cry.verts.new(Vector((-0.0165, 0.0, -0.0010))),
        bm_cry.verts.new(Vector((-0.0086, 0.0172, -0.0010))),
    ]
    ring_mid = [
        bm_cry.verts.new(Vector((0.0, 0.0255, 0.0056))),
        bm_cry.verts.new(Vector((0.0070, 0.0138, 0.0056))),
        bm_cry.verts.new(Vector((0.0134, 0.0, 0.0056))),
        bm_cry.verts.new(Vector((0.0070, -0.0138, 0.0056))),
        bm_cry.verts.new(Vector((0.0, -0.0255, 0.0056))),
        bm_cry.verts.new(Vector((-0.0070, -0.0138, 0.0056))),
        bm_cry.verts.new(Vector((-0.0134, 0.0, 0.0056))),
        bm_cry.verts.new(Vector((-0.0070, 0.0138, 0.0056))),
    ]
    v_apex = bm_cry.verts.new(Vector((0.0, 0.0, 0.0098)))
    v_bot = bm_cry.verts.new(Vector((0.0, 0.0, -0.0025)))
    n_c = len(ring_base)
    for i in range(n_c):
        ni = (i + 1) % n_c
        bm_cry.faces.new((ring_base[i], ring_base[ni], ring_mid[ni], ring_mid[i]))
        bm_cry.faces.new((ring_mid[i], ring_mid[ni], v_apex))
        bm_cry.faces.new((ring_base[ni], ring_base[i], v_bot))

    # Planar UV centered on diamond face so glowing core texture aligns dead-center
    uv_l = bm_cry.loops.layers.uv.verify()
    for f in bm_cry.faces:
        for loop in f.loops:
            u = 0.5 + loop.vert.co.x / 0.032
            v = 0.5 + loop.vert.co.y / 0.060
            loop[uv_l].uv = (u, v)
    bmesh.ops.recalc_face_normals(bm_cry, faces=bm_cry.faces)

    cry_builder = MultiMatBuilder()
    cry_builder.merge(bm_cry, mats["crystal"], smooth=False)
    codex_obj = cry_builder.build_object(bpy, "CodexCrystal", location=(0.0, 0.0, 0.0), sharp_angle_deg=25.0)
    codex_obj.parent = left_obj
    codex_obj.matrix_basis = codex_xform
    return left_obj, codex_obj


# ---------------------------------------------------------------------------
# Hand 2 & 3: SurvivorHandRightGrip & SurvivorHandRightBow
# ---------------------------------------------------------------------------


def _build_right_forearm_and_bracer(
    bm_skin: bmesh.types.BMesh,
    bm_cloth: bmesh.types.BMesh,
    bm_leather: bmesh.types.BMesh,
) -> tuple[Vector, Vector]:
    """Sculpted right forearm + linen wrist wrap + stitched dark-brown rawhide bracer."""
    # Matches entities3d.ts rightArmVisuals: center (+0.06, -0.08, -0.14), axis (-0.218, +0.183, +0.958)
    center_bab = Vector((0.060, -0.080, -0.140))
    axis_bab = Vector((-0.218, 0.183, 0.958)).normalized()

    def r_pt(s: float) -> Vector:
        p = center_bab + axis_bab * s
        return b2bl_v((p.x, p.y, p.z))

    # 1. Sculpted anatomical right forearm (elbow s=-0.195 -> carpal wrist s=+0.196 for seamless palm bridge)
    arm_ss = [-0.195, -0.150, -0.100, -0.050, 0.000, 0.050, 0.095, 0.140, 0.172, 0.196]
    arm_rs = [0.0565, 0.0585, 0.0560, 0.0520, 0.0480, 0.0445, 0.0418, 0.0398, 0.0385, 0.0372]
    _add_swept_tube(
        bm_skin,
        [r_pt(s) for s in arm_ss],
        arm_rs,
        segments=18,
        aspect=0.87,
        up_hint=b2bl_v((0.0, 1.0, 0.0)),
        sculpt_fn=_forearm_sculpt,
        cap_start=True,
        cap_end=True,
    )

    # 2. Stitched dark-brown rawhide bracer (s=-0.015 .. +0.090) with rolled cuff lips
    bracer_ss = [-0.018, -0.008, 0.012, 0.038, 0.064, 0.082, 0.092]
    bracer_rs = [0.0485, 0.0528, 0.0505, 0.0492, 0.0478, 0.0498, 0.0445]
    _add_swept_tube(
        bm_leather,
        [r_pt(s) for s in bracer_ss],
        bracer_rs,
        segments=18,
        aspect=0.88,
        up_hint=b2bl_v((0.0, 1.0, 0.0)),
        cap_start=True,
        cap_end=True,
    )

    # 3. Snug olive-tan linen under-wrap peeking out at wrist edge (s=+0.085 .. +0.145)
    for s0, s1, r0, r1, sd in (
        (0.084, 0.118, 0.0455, 0.0438, 1.1),
        (0.112, 0.146, 0.0438, 0.0422, 2.7),
    ):
        pts_c = [r_pt(s0 + (s1 - s0) * (k / 3.0)) for k in range(4)]
        rads_c = [r0 * 0.96, r0 * 1.02, r1 * 1.02, r1 * 0.96]
        _add_swept_tube(
            bm_cloth,
            pts_c,
            rads_c,
            segments=16,
            aspect=0.88,
            up_hint=b2bl_v((0.0, 1.0, 0.0)),
            sculpt_fn=lambda f, a, s_seed=sd: _wrap_band_sculpt(f, a, s_seed),
            cap_start=True,
            cap_end=True,
        )

    # 4. Raised leather cinch straps around the bracer for crisp 1P silhouette
    for strap_s, strap_r in ((0.005, 0.0532), (0.068, 0.0508)):
        _add_swept_tube(
            bm_leather,
            [r_pt(strap_s - 0.008), r_pt(strap_s), r_pt(strap_s + 0.008)],
            [strap_r * 0.97, strap_r * 1.03, strap_r * 0.97],
            segments=16,
            aspect=0.88,
            up_hint=b2bl_v((0.0, 1.0, 0.0)),
            cap_start=True,
            cap_end=True,
        )

    return r_pt(-0.225), r_pt(0.240)


def _build_right_hand_grip(
    bpy: Any,
    mats: dict[str, Any],
    *,
    location: tuple[float, float, float],
) -> Any:
    """Right forearm + stitched bracer + 5-finger curled grip around vertical tool handle axis."""
    bm_skin = bmesh.new()
    bm_nail = bmesh.new()
    bm_cloth = bmesh.new()
    bm_leather = bmesh.new()

    p0_uv, p1_uv = _build_right_forearm_and_bracer(bm_skin, bm_cloth, bm_leather)

    # Sculpted Right Palm on the outer (+X_bab) side of tool handle cavity (x_B ≈ -0.002, z_B ≈ +0.056)
    _add_organic_palm(
        bm_skin,
        center_b=(0.023, -0.008, 0.045),
        rot_b=(0.06, -0.18, -1.42),
        width=0.084,
        length=0.090,
        thickness=0.038,
        thumb_side_sign=+1.0,  # Thenar pad on upper-inner side toward thumb
        knuckle_arch=0.007,
    )

    # 4 Articulated Curled Grip Fingers pressing snugly side-by-side around handle axis
    # (x_B=-0.002, z_B=+0.056, r≈0.020-0.026m) with tight inter-finger pitch so zero
    # backlit air-gaps appear between curled fingers.
    grip_fingers = [
        # (y_center, rad, z_fwd_boost, wrap_tightness)
        (+0.0215, 0.0126, +0.003, 1.00),  # Index (top)
        (+0.0060, 0.0130, +0.005, 1.02),  # Middle
        (-0.0095, 0.0122, +0.002, 0.98),  # Ring
        (-0.0245, 0.0110, -0.002, 0.94),  # Pinky (bottom)
    ]
    for fy, frad, zb, wt in grip_fingers:
        j0 = (0.023, fy, 0.062 + zb * 0.4)
        j1 = (0.006, fy + 0.0005, 0.085 + zb * 0.7)
        j2 = (-0.023 * wt, fy - 0.0005, 0.075 + zb * 0.4)
        j3 = (-0.021 * wt, fy - 0.0015, 0.049 + zb * 0.2)
        _add_articulated_finger(
            bm_skin,
            bm_nail,
            [j0, j1, j2, j3],
            frad,
            dorsal_hint_bab=(-0.45, 0.15, 0.88),
            segments=10,
        )

    # Opposable Right Thumb wrapping firmly over the top of the handle & locking onto index/middle knuckles
    _add_articulated_finger(
        bm_skin,
        bm_nail,
        [
            (0.010, 0.016, 0.028),
            (-0.010, 0.031, 0.048),
            (-0.020, 0.033, 0.068),
            (-0.005, 0.030, 0.083),
        ],
        0.0128,
        dorsal_hint_bab=(-0.25, 0.94, 0.25),
        segments=10,
    )

    _apply_aligned_cylindrical_uvs(bm_skin, p0_uv, p1_uv, scale_u=1.6, scale_v=1.8)
    _apply_aligned_cylindrical_uvs(bm_cloth, p0_uv, p1_uv, scale_u=1.9, scale_v=3.2)
    _apply_aligned_cylindrical_uvs(bm_leather, p0_uv, p1_uv, scale_u=1.5, scale_v=2.8)

    builder = MultiMatBuilder()
    builder.merge(bm_skin, mats["skin"], smooth=True)
    builder.merge(bm_nail, mats["nail"], smooth=True)
    builder.merge(bm_cloth, mats["cloth"], smooth=True)
    builder.merge(bm_leather, mats["leather"], smooth=True)
    return builder.build_object(bpy, "SurvivorHandRightGrip", location=location, sharp_angle_deg=56.0)


def _build_right_hand_bow(
    bpy: Any,
    mats: dict[str, Any],
    *,
    location: tuple[float, float, float],
) -> Any:
    """Right forearm + bracer + 2H Tranq Bow archery string-hook / nock-pinch draw pose."""
    bm_skin = bmesh.new()
    bm_nail = bmesh.new()
    bm_cloth = bmesh.new()
    bm_leather = bmesh.new()

    p0_uv, p1_uv = _build_right_forearm_and_bracer(bm_skin, bm_cloth, bm_leather)

    # Vertical streamlined archery draw palm matching entities3d.ts:6208-6210
    _add_organic_palm(
        bm_skin,
        center_b=(0.012, -0.008, 0.044),
        rot_b=(0.04, -0.26, -1.52),
        width=0.084,
        length=0.088,
        thickness=0.036,
        thumb_side_sign=+1.0,
        knuckle_arch=0.005,
    )

    # Mediterranean string-hook draw:
    bow_fingers = [
        (+0.021, 0.0106, -0.022, 0.094, 0.088),  # Index (above nock)
        (-0.004, 0.0110, -0.024, 0.097, 0.090),  # Middle (below nock)
        (-0.024, 0.0102, -0.022, 0.093, 0.086),  # Ring (below nock)
        (-0.041, 0.0090, -0.016, 0.082, 0.070),  # Pinky (tucked)
    ]
    for fy, frad, hook_x, z_pip, z_tip in bow_fingers:
        j0 = (0.010, fy, 0.068)
        j1 = (0.000, fy, z_pip)
        j2 = (hook_x * 0.72, fy - 0.001, z_tip + 0.004)
        j3 = (hook_x, fy - 0.002, z_tip - 0.010)
        _add_articulated_finger(
            bm_skin,
            bm_nail,
            [j0, j1, j2, j3],
            frad,
            dorsal_hint_bab=(0.65, 0.15, 0.74),
            segments=10,
        )

    # Thumb tucked high as jaw/cheek anchor above arrow nock
    _add_articulated_finger(
        bm_skin,
        bm_nail,
        [
            (0.004, 0.016, 0.030),
            (-0.008, 0.028, 0.052),
            (-0.016, 0.030, 0.072),
            (-0.018, 0.026, 0.086),
        ],
        0.0120,
        dorsal_hint_bab=(0.20, 0.92, 0.30),
        segments=10,
    )

    _apply_aligned_cylindrical_uvs(bm_skin, p0_uv, p1_uv, scale_u=1.6, scale_v=1.8)
    _apply_aligned_cylindrical_uvs(bm_cloth, p0_uv, p1_uv, scale_u=1.9, scale_v=3.2)
    _apply_aligned_cylindrical_uvs(bm_leather, p0_uv, p1_uv, scale_u=1.5, scale_v=2.8)

    builder = MultiMatBuilder()
    builder.merge(bm_skin, mats["skin"], smooth=True)
    builder.merge(bm_nail, mats["nail"], smooth=True)
    builder.merge(bm_cloth, mats["cloth"], smooth=True)
    builder.merge(bm_leather, mats["leather"], smooth=True)
    return builder.build_object(bpy, "SurvivorHandRightBow", location=location, sharp_angle_deg=56.0)


# ---------------------------------------------------------------------------
# Public Entrypoint (blender_runner.py)
# ---------------------------------------------------------------------------


def build_model(bpy: Any, params: dict[str, Any] | None = None) -> None:
    _ = params

    skin_alb, skin_rough, skin_bump = gen_survivor_skin_maps(size=1024, seed=701)
    mat_skin = _make_pbr_material(
        bpy,
        "SurvivorSkinMat",
        skin_alb,
        roughness_map=skin_rough[::2, ::2].copy(),
        bump_map=skin_bump[::2, ::2].copy(),
        bump_strength=0.40,
        normal_slope=2.6,
        metallic=0.0,
        jpeg_quality=85,
    )

    nail_alb, nail_rough, nail_bump = gen_fingernail_maps(size=256, seed=719)
    mat_nail = _make_pbr_material(
        bpy,
        "SurvivorNailMat",
        nail_alb,
        roughness_map=nail_rough[::2, ::2].copy(),
        bump_map=nail_bump[::2, ::2].copy(),
        bump_strength=0.22,
        normal_slope=2.0,
        metallic=0.0,
        jpeg_quality=82,
    )

    cloth_alb, cloth_rough, cloth_bump = gen_linen_wrap_maps(size=1024, seed=733)
    mat_cloth = _make_pbr_material(
        bpy,
        "SurvivorClothWrapMat",
        cloth_alb,
        roughness_map=cloth_rough[::2, ::2].copy(),
        bump_map=cloth_bump[::2, ::2].copy(),
        bump_strength=0.54,
        normal_slope=3.0,
        metallic=0.0,
        jpeg_quality=84,
    )

    leather_alb, leather_rough, leather_bump = gen_rawhide_bracer_maps(size=1024, seed=751)
    mat_leather = _make_pbr_material(
        bpy,
        "SurvivorLeatherBracerMat",
        leather_alb,
        roughness_map=leather_rough[::2, ::2].copy(),
        bump_map=leather_bump[::2, ::2].copy(),
        bump_strength=0.52,
        normal_slope=3.0,
        metallic=0.04,
        jpeg_quality=84,
    )

    bez_alb, bez_rough, bez_met, bez_bump = gen_gunmetal_bezel_maps(size=256, seed=769)
    mat_bezel = _make_pbr_material(
        bpy,
        "CodexBezelMat",
        bez_alb,
        roughness_map=bez_rough[::2, ::2].copy(),
        bump_map=bez_bump,
        bump_strength=0.42,
        normal_slope=2.6,
        metallic=bez_met[::2, ::2].copy(),
        jpeg_quality=84,
    )

    cry_alb, cry_em, cry_bump = gen_codex_crystal_maps(size=256, seed=787)
    mat_crystal = _make_pbr_material(
        bpy,
        "CodexCrystalMat",
        cry_alb,
        bump_map=cry_bump,
        bump_strength=0.24,
        normal_slope=2.2,
        metallic=0.10,
        roughness=0.14,
        emission_rgb=cry_em,
        emission_strength=3.4,
        jpeg_quality=86,
    )

    mats = {
        "skin": mat_skin,
        "nail": mat_nail,
        "cloth": mat_cloth,
        "leather": mat_leather,
        "bezel": mat_bezel,
        "crystal": mat_crystal,
    }

    # Lay the 3 hand assemblies cleanly side-by-side along Blender X so studio contact sheets
    # inspect every finger, bracer, wrap, and CodexCrystal with zero overlap, while keeping
    # combined max extent == 0.65m (scale_factor == 1.000) and each hand's local origin 1:1.
    _build_left_hand_and_codex(bpy, mats, location=(+0.19, 0.0, 0.0))
    _build_right_hand_grip(bpy, mats, location=(0.0, 0.0, 0.0))
    _build_right_hand_bow(bpy, mats, location=(-0.19, 0.0, 0.0))
